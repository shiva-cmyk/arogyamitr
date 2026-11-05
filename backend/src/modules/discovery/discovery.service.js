const mongoose = require("mongoose");

const Doctor = require("../doctors/doctor.model");
const Hospital = require("../hospitals/hospital.model");

const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;
const MAX_RADIUS_KM = 100;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const containsIgnoreCase = (value) => ({
    $regex: escapeRegex(String(value).trim()),
    $options: "i",
});

const parsePaging = ({ page, limit }) => {
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageSize = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Number.parseInt(limit, 10) || DEFAULT_PAGE_SIZE)
    );

    return {
        page: pageNumber,
        limit: pageSize,
        skip: (pageNumber - 1) * pageSize,
    };
};

const paged = (items, total, paging) => ({
    items,
    page: paging.page,
    limit: paging.limit,
    total,
    totalPages: Math.ceil(total / paging.limit),
});

// Public doctor card. Contact details and internal fields stay private.
const DOCTOR_PUBLIC_PROJECTION = {
    name: "$user.name",
    specialization: 1,
    qualification: 1,
    experience: 1,
    consultationFee: 1,
    bio: 1,
    licenseNumber: 1,
    consultationTimings: 1,
    slotDurationMinutes: 1,
    timeZone: 1,
    offersVideo: 1,
    isVerified: 1,
    clinic: 1,
    hospital: {
        _id: "$hospital._id",
        hospitalName: "$hospital.hospitalName",
        hospitalType: "$hospital.hospitalType",
        address: "$hospital.address",
    },
};

const doctorPipeline = (match, extraMatch = {}) => [
    { $match: { isVerified: true, ...match } },
    {
        $lookup: {
            from: Hospital.collection.name,
            localField: "hospitalId",
            foreignField: "_id",
            as: "hospital",
        },
    },
    { $unwind: "$hospital" },
    {
        $lookup: {
            from: "users",
            localField: "userId",
            foreignField: "_id",
            as: "user",
        },
    },
    { $unwind: "$user" },
    {
        $match: {
            "hospital.isVerified": true,
            "user.isActive": true,
            ...extraMatch,
        },
    },
];

// GET /api/doctors?q=&specialization=&city=&hospitalId=&page=&limit=
const searchDoctors = async (query = {}) => {
    const paging = parsePaging(query);
    const match = {};
    const extraMatch = {};

    if (query.specialization) {
        match.specialization = containsIgnoreCase(query.specialization);
    }

    if (query.hospitalId) {
        if (!mongoose.Types.ObjectId.isValid(query.hospitalId)) {
            throw httpError("Invalid hospitalId", 400);
        }

        match.hospitalId = new mongoose.Types.ObjectId(query.hospitalId);
    }

    if (query.city) {
        extraMatch.$or = [
            { "hospital.address.city": containsIgnoreCase(query.city) },
            { "clinic.address.city": containsIgnoreCase(query.city) },
        ];
    }

    if (query.q) {
        const text = containsIgnoreCase(query.q);
        const textMatch = [
            { "user.name": text },
            { specialization: text },
            { "hospital.hospitalName": text },
        ];

        if (extraMatch.$or) {
            extraMatch.$and = [{ $or: extraMatch.$or }, { $or: textMatch }];
            delete extraMatch.$or;
        } else {
            extraMatch.$or = textMatch;
        }
    }

    const [result] = await Doctor.aggregate([
        ...doctorPipeline(match, extraMatch),
        {
            $facet: {
                items: [
                    { $sort: { experience: -1, _id: 1 } },
                    { $skip: paging.skip },
                    { $limit: paging.limit },
                    { $project: DOCTOR_PUBLIC_PROJECTION },
                ],
                total: [{ $count: "count" }],
            },
        },
    ]);

    return paged(result.items, result.total[0]?.count || 0, paging);
};

const getPublicDoctor = async (doctorId) => {
    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        throw httpError("Invalid doctorId", 400);
    }

    const [doctor] = await Doctor.aggregate([
        ...doctorPipeline({ _id: new mongoose.Types.ObjectId(doctorId) }),
        { $project: DOCTOR_PUBLIC_PROJECTION },
    ]);

    if (!doctor) {
        throw httpError("Doctor not found", 404);
    }

    return doctor;
};

const HOSPITAL_PUBLIC_FIELDS = {
    hospitalName: 1,
    hospitalType: 1,
    description: 1,
    phone: 1,
    email: 1,
    website: 1,
    address: 1,
    location: 1,
    specializations: 1,
    facilities: 1,
    emergencyAvailable: 1,
    operatingHours: 1,
    isVerified: 1,
};

// GET /api/hospitals?lng=&lat=&radiusKm=&city=&specialization=&emergency=true
// With lng/lat, results are nearest first and include distanceKm.
const searchHospitals = async (query = {}) => {
    const paging = parsePaging(query);
    const match = { isVerified: true };

    if (query.city) {
        match["address.city"] = containsIgnoreCase(query.city);
    }

    if (query.specialization) {
        match.specializations = containsIgnoreCase(query.specialization);
    }

    if (query.emergency === "true") {
        match.emergencyAvailable = true;
    }

    if (query.q) {
        match.hospitalName = containsIgnoreCase(query.q);
    }

    const hasLocation = query.lng !== undefined || query.lat !== undefined;
    const pipeline = [];

    if (hasLocation) {
        const longitude = Number(query.lng);
        const latitude = Number(query.lat);
        const radiusKm = Math.min(
            MAX_RADIUS_KM,
            Number(query.radiusKm) || 10
        );

        if (
            !Number.isFinite(longitude) ||
            !Number.isFinite(latitude) ||
            Math.abs(longitude) > 180 ||
            Math.abs(latitude) > 90
        ) {
            throw httpError("lng and lat must be valid coordinates", 400);
        }

        pipeline.push({
            $geoNear: {
                near: { type: "Point", coordinates: [longitude, latitude] },
                distanceField: "distanceMeters",
                maxDistance: radiusKm * 1000,
                query: match,
                spherical: true,
            },
        });
    } else {
        pipeline.push({ $match: match }, { $sort: { hospitalName: 1 } });
    }

    const [result] = await Hospital.aggregate([
        ...pipeline,
        {
            $facet: {
                items: [
                    { $skip: paging.skip },
                    { $limit: paging.limit },
                    {
                        $project: {
                            ...HOSPITAL_PUBLIC_FIELDS,
                            distanceKm: {
                                $round: [
                                    { $divide: ["$distanceMeters", 1000] },
                                    2,
                                ],
                            },
                        },
                    },
                ],
                total: [{ $count: "count" }],
            },
        },
    ]);

    return paged(result.items, result.total[0]?.count || 0, paging);
};

const getPublicHospital = async (hospitalId) => {
    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
        throw httpError("Invalid hospitalId", 400);
    }

    const hospital = await Hospital.findOne(
        { _id: hospitalId, isVerified: true },
        HOSPITAL_PUBLIC_FIELDS
    ).lean();

    if (!hospital) {
        throw httpError("Hospital not found", 404);
    }

    const doctors = await searchDoctors({ hospitalId, limit: MAX_PAGE_SIZE });

    return {
        ...hospital,
        doctors: doctors.items,
    };
};

module.exports = {
    searchDoctors,
    getPublicDoctor,
    searchHospitals,
    getPublicHospital,
};
