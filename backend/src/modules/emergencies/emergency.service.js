const Emergency = require("./emergency.model");
const Patient = require("../patients/patient.model");
const Hospital = require("../hospitals/hospital.model");
const Ambulance = require("../ambulances/ambulance.model");
const {
    validateCreateEmergency,
    validateObjectId,
} = require("./emergency.validation");
const {
    publishEmergencyUpdate,
    notifyHospitalOfIncoming,
    notifyHospitalOfWithdrawal,
} = require("./emergency.events");
const sms = require("./emergency.sms");
const { estimateEta } = require("../../utils/geo");

// How long a hospital has to answer an SOS before it escalates to the next
// one. Read per call so tests and demos can change it.
const offerTimeoutMs = () => {
    const seconds = Number(process.env.EMERGENCY_OFFER_TIMEOUT_SECONDS);
    return (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
};

// Search radius steps in km: nearer hospitals are always tried first, and
// the radius only widens once every hospital in the smaller step is out.
const radiusStepsKm = () => {
    const steps = String(process.env.EMERGENCY_SEARCH_RADII_KM || "10,25,50")
        .split(",")
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);

    return steps.length ? steps : [10, 25, 50];
};

const maxRadiusMeters = () => radiusStepsKm().at(-1) * 1000;

// Emergencies better served by a hospital with a free ICU bed.
const ICU_PREFERRED_TYPES = ["CARDIAC", "BREATHING", "UNCONSCIOUS"];

const NON_CANCELLABLE_STATUSES = [
    "COMPLETED",
    "CANCELLED",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// Statuses a hospital is actively handling after accepting.
const HOSPITAL_ACTIVE_STATUSES = [
    "HOSPITAL_ACCEPTED",
    "AMBULANCE_ASSIGNED",
    "AMBULANCE_DISPATCHED",
    "ARRIVING",
    "PATIENT_PICKED_UP",
    "HOSPITAL_ARRIVED",
];

// What a patient needs to know about the hospital handling their SOS.
const HOSPITAL_PUBLIC_FIELDS =
    "hospitalName hospitalType phone address location emergencyAvailable";

const AMBULANCE_FIELDS =
    "hospitalId vehicleNumber driverName driverPhone status currentLocation assignedEmergencyId createdAt updatedAt";

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const assertValidEmergencyId = (emergencyId) => {
    if (!validateObjectId(emergencyId)) {
        throw httpError(
            "Invalid emergencyId. Expected MongoDB ObjectId.",
            400
        );
    }
};

const getPatientOrThrow = async (userId) => {
    const patient = await Patient.findOne({ userId });

    if (!patient) {
        throw httpError("Patient profile not found", 404);
    }

    return patient;
};

const getHospitalOrThrow = async (userId) => {
    const hospital = await Hospital.findOne({ userId });

    if (!hospital) {
        throw httpError("Hospital profile not found", 404);
    }

    return hospital;
};

const getPatientEmergencyOrThrow = async (patient, emergencyId) => {
    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    });

    if (!emergency) {
        throw httpError("Emergency request not found", 404);
    }

    return emergency;
};

// Hospitals that can take an SOS right now: verified, emergency service on,
// and not switched to "not accepting" in their live capacity.
const routableHospitalFilter = (excludedIds = []) => ({
    emergencyAvailable: true,
    isVerified: true,
    "emergencyCapacity.acceptingEmergencies": { $ne: false },
    _id: { $nin: excludedIds },
});

// Nearest routable hospitals that have not declined this SOS, for the
// patient's own list. Unverified hospitals never receive emergencies.
const nearbyHospitalQuery = (emergency, maxDistance = maxRadiusMeters()) => {
    const [longitude, latitude] = emergency.patientLocation.coordinates;

    return Hospital.find({
        ...routableHospitalFilter(emergency.rejectedHospitalIds || []),
        location: {
            $near: {
                $geometry: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
                $maxDistance: maxDistance,
            },
        },
    });
};

// Picks the next hospital for automatic routing, or null if none is left.
// Skips hospitals that declined or let an offer lapse (unless
// includeTimedOut), plus any in `exclude`. Within the smallest radius step
// that has a candidate, ICU-dependent emergencies go to the nearest hospital
// reporting a free ICU bed, falling back to the nearest one overall.
const findNextHospital = async (
    emergency,
    { exclude = [], includeTimedOut = false } = {}
) => {
    const excluded = [
        ...(emergency.rejectedHospitalIds || []),
        ...(includeTimedOut ? [] : emergency.timedOutHospitalIds || []),
        ...exclude.filter(Boolean),
    ];
    const steps = radiusStepsKm();

    const candidates = await Hospital.aggregate([
        {
            $geoNear: {
                near: {
                    type: "Point",
                    coordinates: emergency.patientLocation.coordinates,
                },
                distanceField: "distanceMeters",
                maxDistance: steps.at(-1) * 1000,
                spherical: true,
                query: routableHospitalFilter(excluded),
            },
        },
        { $limit: 100 },
        {
            $project: {
                hospitalName: 1,
                phone: 1,
                emergencyCapacity: 1,
                distanceMeters: 1,
            },
        },
    ]);

    const wantsIcu = ICU_PREFERRED_TYPES.includes(emergency.emergencyType);

    for (const radiusKm of steps) {
        const inStep = candidates.filter(
            (c) => c.distanceMeters <= radiusKm * 1000
        );

        if (inStep.length === 0) {
            continue;
        }

        const withIcu = wantsIcu
            ? inStep.find((c) => c.emergencyCapacity?.icuBedsAvailable > 0)
            : null;

        return { hospital: withIcu || inStep[0], radiusKm };
    }

    return null;
};

const WITHDRAWAL_REASONS = {
    TIMED_OUT: "No answer in time. The SOS was passed to the next hospital.",
    WITHDRAWN: "Routed to another hospital",
};

// Moves a REQUESTED emergency from its current offer (if any) to
// `candidate.hospital`, or records that no hospital is available, then tells
// everyone involved. `outcome` records how the current offer ended.
//
// The write is guarded on the exact offer it replaces (hospital and
// offeredAt), so of several concurrent attempts (a hospital answering, the
// escalation sweep on two servers, the patient picking a hospital) exactly
// one wins and the others get a 409 instead of double-routing.
const offerToHospital = async (
    emergency,
    candidate,
    { outcome = "WITHDRAWN", now = new Date() } = {}
) => {
    const hospital = candidate?.hospital || null;
    const previousHospitalId = emergency.hospitalId || null;

    const update = {
        $set: {
            hospitalId: hospital ? hospital._id : null,
            routingStatus: hospital
                ? "AWAITING_HOSPITAL"
                : "NO_HOSPITAL_AVAILABLE",
            offeredAt: hospital ? now : null,
            offerExpiresAt: hospital
                ? new Date(now.getTime() + offerTimeoutMs())
                : null,
            searchRadiusKm: candidate?.radiusKm ?? null,
            lastRoutedAt: now,
        },
    };

    if (previousHospitalId) {
        update.$push = {
            offers: {
                hospitalId: previousHospitalId,
                offeredAt: emergency.offeredAt || null,
                resolvedAt: now,
                outcome,
            },
        };

        if (outcome === "REJECTED") {
            update.$addToSet = { rejectedHospitalIds: previousHospitalId };
        } else if (outcome === "TIMED_OUT") {
            update.$addToSet = { timedOutHospitalIds: previousHospitalId };
        }
    }

    const updated = await Emergency.findOneAndUpdate(
        {
            _id: emergency._id,
            status: "REQUESTED",
            hospitalId: previousHospitalId,
            offeredAt: emergency.offeredAt || null,
        },
        update,
        { returnDocument: "after" }
    );

    if (!updated) {
        throw httpError(
            "Emergency is no longer awaiting a hospital",
            409
        );
    }

    if (
        previousHospitalId &&
        WITHDRAWAL_REASONS[outcome] &&
        (!hospital || !previousHospitalId.equals(hospital._id))
    ) {
        notifyHospitalOfWithdrawal(
            previousHospitalId,
            updated._id,
            WITHDRAWAL_REASONS[outcome]
        );
    }

    if (hospital) {
        await notifyHospitalOfIncoming(hospital._id, updated);
    }

    await publishEmergencyUpdate(updated);

    if (!hospital) {
        // Not awaited: an SMS provider can be slow, the SOS must not be.
        sms.noHospitalAvailable(updated);
    }

    return updated;
};

// Passes the SOS on from its current offer to the next hospital.
const routeToNearestHospital = async (emergency, options = {}) => {
    const candidate = await findNextHospital(emergency, {
        exclude: [emergency.hospitalId],
    });

    return offerToHospital(emergency, candidate, options);
};

// A hospital that stops accepting emergencies hands back any SOS still
// waiting for its answer, so the patient isn't left waiting for a timeout.
const rerouteOffersFrom = async (hospitalId) => {
    const waiting = await Emergency.find({
        status: "REQUESTED",
        hospitalId,
    });

    for (const emergency of waiting) {
        try {
            await routeToNearestHospital(emergency, { outcome: "WITHDRAWN" });
        } catch (error) {
            if (error.statusCode !== 409) {
                console.error(
                    `Re-routing emergency ${emergency._id} failed:`,
                    error.message
                );
            }
        }
    }

    return waiting.length;
};

// Adds the estimated ambulance arrival to an emergency for API responses.
// The estimate is straight-line distance at an assumed city speed.
const withEta = (emergency, hospitalLocation) => {
    const json =
        typeof emergency?.toJSON === "function" ? emergency.toJSON() : emergency;
    const ambulance =
        json.ambulanceId && json.ambulanceId.currentLocation
            ? json.ambulanceId
            : null;
    const eta = estimateEta({
        status: json.status,
        ambulanceLocation: ambulance?.currentLocation,
        patientLocation: json.patientLocation,
        hospitalLocation: hospitalLocation || json.hospitalId?.location,
    });

    return {
        ...json,
        etaMinutes: eta.etaMinutes,
        etaTarget: eta.etaTarget,
        etaDistanceKm: eta.distanceKm,
    };
};

// raisedByUserId: the guardian, when raised for a dependant (actingFor).
const createEmergency = async (userId, data, { raisedByUserId = null } = {}) => {
    const errors = validateCreateEmergency(data);

    if (Object.keys(errors).length > 0) {
        const error = httpError("Invalid emergency request", 400);
        error.details = errors;
        throw error;
    }

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.create({
        patientId: patient._id,
        patientLocation: {
            type: "Point",
            coordinates: data.patientLocation.coordinates,
        },
        emergencyType: data.emergencyType || "MEDICAL",
        description: data.description || undefined,
        raisedBy: raisedByUserId,
    });

    // Not awaited: the family is told, but never at the cost of a delay.
    sms.sosRaised(emergency);

    // Route immediately so a hospital is alerted without further taps.
    // The SOS itself is already saved, so a routing failure must not lose
    // it: the escalation sweep retries UNROUTED requests, and the patient
    // can still pick a hospital.
    try {
        return await routeToNearestHospital(emergency);
    } catch (error) {
        console.error(
            `Routing emergency ${emergency._id} failed:`,
            error.message
        );

        return emergency;
    }
};

const getMyEmergencies = async (userId) => {
    const patient = await getPatientOrThrow(userId);

    const emergencies = await Emergency.find({
        patientId: patient._id,
    })
        .populate("hospitalId", HOSPITAL_PUBLIC_FIELDS)
        .populate("ambulanceId", AMBULANCE_FIELDS)
        .populate("raisedBy", "name")
        .sort({ createdAt: -1 });

    return emergencies.map((emergency) => withEta(emergency));
};

const getEmergencyById = async (userId, emergencyId) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.findOne({
        _id: emergencyId,
        patientId: patient._id,
    })
        .populate("hospitalId", HOSPITAL_PUBLIC_FIELDS)
        .populate("ambulanceId", AMBULANCE_FIELDS);

    if (!emergency) {
        throw httpError("Emergency request not found", 404);
    }

    return withEta(emergency);
};

const cancelEmergency = async (userId, emergencyId, reason) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);

    const emergency = await Emergency.findOneAndUpdate(
        {
            _id: emergencyId,
            patientId: patient._id,
            status: { $nin: NON_CANCELLABLE_STATUSES },
        },
        {
            $set: {
                status: "CANCELLED",
                cancelledAt: new Date(),
                cancellationReason: reason || "Cancelled by patient",
                offerExpiresAt: null,
            },
        },
        { returnDocument: "after" }
    );

    if (!emergency) {
        const existing = await getPatientEmergencyOrThrow(
            patient,
            emergencyId
        );

        throw httpError(
            `Emergency cannot be cancelled in ${existing.status} status`,
            400
        );
    }

    // Release the ambulance so the hospital can send it elsewhere.
    if (emergency.ambulanceId) {
        await Ambulance.updateOne(
            {
                _id: emergency.ambulanceId,
                assignedEmergencyId: emergency._id,
            },
            {
                $set: {
                    status: "AVAILABLE",
                    assignedEmergencyId: null,
                },
            }
        );
    }

    await publishEmergencyUpdate(emergency);

    return emergency;
};

const findNearbyHospitals = async (
    userId,
    emergencyId,
    maxDistance = maxRadiusMeters()
) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    return nearbyHospitalQuery(emergency, maxDistance)
        .select(HOSPITAL_PUBLIC_FIELDS)
        .limit(10);
};

// "Try again" from the patient: the nearest hospital not yet tried, or, once
// all have been tried, the nearest one that let its offer lapse (it may be
// staffed now). Hospitals that declined are never asked again.
const sendToNearbyHospital = async (userId, emergencyId) => {
    assertValidEmergencyId(emergencyId);

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    if (emergency.status !== "REQUESTED") {
        throw httpError(
            `Nearby hospital cannot be selected in ${emergency.status} status`,
            400
        );
    }

    const exclude = [emergency.hospitalId];
    const candidate =
        (await findNextHospital(emergency, { exclude })) ||
        (await findNextHospital(emergency, { exclude, includeTimedOut: true }));

    if (!candidate) {
        throw httpError("No emergency-enabled hospital found nearby", 404);
    }

    const updated = await offerToHospital(emergency, candidate, {
        outcome: "WITHDRAWN",
    });

    return {
        emergency: updated,
        hospital: candidate.hospital,
    };
};

const selectHospital = async (userId, emergencyId, hospitalId) => {
    assertValidEmergencyId(emergencyId);

    if (!validateObjectId(hospitalId)) {
        throw httpError(
            "Invalid hospitalId. Expected MongoDB ObjectId.",
            400
        );
    }

    const patient = await getPatientOrThrow(userId);
    const emergency = await getPatientEmergencyOrThrow(patient, emergencyId);

    if (emergency.status !== "REQUESTED") {
        throw httpError(
            `Hospital cannot be selected in ${emergency.status} status`,
            400
        );
    }

    const hospital = await Hospital.findOne({
        _id: hospitalId,
        emergencyAvailable: true,
        isVerified: true,
    });

    if (!hospital) {
        throw httpError(
            "Hospital not found or emergency service is unavailable",
            404
        );
    }

    if (
        (emergency.rejectedHospitalIds || []).some((id) =>
            id.equals(hospital._id)
        )
    ) {
        throw httpError(
            "This hospital has already declined the emergency",
            400
        );
    }

    if (hospital.emergencyCapacity?.acceptingEmergencies === false) {
        throw httpError(
            "This hospital is not accepting emergencies right now",
            400
        );
    }

    // Already waiting on this hospital: nothing to change.
    if (emergency.hospitalId && emergency.hospitalId.equals(hospital._id)) {
        return emergency;
    }

    const nearbyHospital = await nearbyHospitalQuery(emergency).findOne({
        _id: hospital._id,
    });

    if (!nearbyHospital) {
        throw httpError(
            "Selected hospital is not within the emergency service area",
            400
        );
    }

    return offerToHospital(
        emergency,
        { hospital, radiusKm: null },
        { outcome: "WITHDRAWN" }
    );
};

const respondToEmergency = async (userId, emergencyId, action) => {
    assertValidEmergencyId(emergencyId);

    if (!["ACCEPT", "REJECT"].includes(action)) {
        throw httpError("Invalid action. Use ACCEPT or REJECT.", 400);
    }

    const hospital = await getHospitalOrThrow(userId);

    // Explains why this hospital can't answer the SOS (any more).
    const refuse = async () => {
        const existing = await Emergency.findById(emergencyId);

        if (!existing) {
            throw httpError("Emergency request not found", 404);
        }

        if (
            existing.status === "REQUESTED" &&
            (existing.timedOutHospitalIds || []).some((id) =>
                id.equals(hospital._id)
            )
        ) {
            throw httpError(
                "No answer was received in time, so this SOS was passed to another hospital",
                409
            );
        }

        if (
            !existing.hospitalId ||
            !existing.hospitalId.equals(hospital._id)
        ) {
            throw httpError(
                "This emergency is not assigned to your hospital",
                403
            );
        }

        throw httpError(
            `Emergency cannot be responded to in ${existing.status} status`,
            409
        );
    };

    // Only the hospital the SOS is currently offered to may answer it, and
    // only while it is still waiting.
    const current = await Emergency.findOne({
        _id: emergencyId,
        status: "REQUESTED",
        hospitalId: hospital._id,
    });

    if (!current) {
        return refuse();
    }

    if (action === "REJECT") {
        // A rejection passes the SOS to the next nearest hospital. If none
        // is left, the emergency stays open and is flagged so the patient is
        // told to use 108/112, rather than being silently cancelled.
        try {
            return await routeToNearestHospital(current, {
                outcome: "REJECTED",
            });
        } catch (error) {
            if (error.statusCode === 409) {
                return refuse();
            }
            throw error;
        }
    }

    // Guarded on this exact offer: concurrent answers, or the escalation
    // sweep moving it on, can't both win. A late answer still counts as long
    // as the SOS hasn't actually been passed on yet.
    const now = new Date();
    const emergency = await Emergency.findOneAndUpdate(
        {
            _id: current._id,
            status: "REQUESTED",
            hospitalId: hospital._id,
            offeredAt: current.offeredAt || null,
        },
        {
            $set: {
                status: "HOSPITAL_ACCEPTED",
                routingStatus: "ACCEPTED",
                hospitalAcceptedAt: now,
                offerExpiresAt: null,
            },
            $push: {
                offers: {
                    hospitalId: hospital._id,
                    offeredAt: current.offeredAt || null,
                    resolvedAt: now,
                    outcome: "ACCEPTED",
                },
            },
        },
        { returnDocument: "after" }
    );

    if (!emergency) {
        return refuse();
    }

    publishEmergencyUpdate(emergency);
    sms.hospitalAccepted(emergency, hospital);

    return emergency;
};

// Hospital inbox: SOS requests waiting for this hospital's answer, and the
// emergencies it has accepted and is still handling.
const getHospitalEmergencies = async (userId) => {
    const hospital = await getHospitalOrThrow(userId);

    // What an emergency team needs before the patient arrives.
    const patientFields = {
        path: "patientId",
        select:
            "userId dateOfBirth gender bloodGroup allergies medicalHistory emergencyContact",
        populate: { path: "userId", select: "name phone" },
    };

    const [incoming, active] = await Promise.all([
        Emergency.find({
            hospitalId: hospital._id,
            status: "REQUESTED",
        })
            .populate(patientFields)
            .populate("raisedBy", "name phone")
            .sort({ createdAt: 1 }),
        Emergency.find({
            hospitalId: hospital._id,
            status: { $in: HOSPITAL_ACTIVE_STATUSES },
        })
            .populate(patientFields)
            .populate("raisedBy", "name phone")
            .populate("ambulanceId", AMBULANCE_FIELDS)
            .sort({ createdAt: 1 }),
    ]);

    return {
        incoming,
        active: active.map((emergency) =>
            withEta(emergency, hospital.location)
        ),
        // Lets the console correct for clock skew in offer countdowns.
        serverTime: new Date(),
        offerTimeoutSeconds: offerTimeoutMs() / 1000,
    };
};

module.exports = {
    createEmergency,
    getMyEmergencies,
    getEmergencyById,
    cancelEmergency,
    findNearbyHospitals,
    selectHospital,
    sendToNearbyHospital,
    respondToEmergency,
    getHospitalEmergencies,
    // Routing internals shared with the escalation sweep and capacity.
    findNextHospital,
    offerToHospital,
    routeToNearestHospital,
    rerouteOffersFrom,
    withEta,
    offerTimeoutMs,
};
