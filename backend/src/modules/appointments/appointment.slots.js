const Appointment = require("./appointment.model");
const {
    isValidDateString,
    zonedToUtc,
    localDateOf,
    weekdayOf,
} = require("../../utils/zonedTime");

// How far ahead patients may book.
const BOOKING_WINDOW_DAYS = 60;

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

// Every slot start for a doctor on a calendar date (in the doctor's zone),
// from their published consultation timings.
const generateSlots = (doctor, date) => {
    const timeZone = doctor.timeZone || "Asia/Kolkata";
    const durationMs = (doctor.slotDurationMinutes || 15) * 60000;
    const day = weekdayOf(date);
    const slots = [];

    for (const timing of doctor.consultationTimings || []) {
        if (timing.day !== day) {
            continue;
        }

        const windowStart = zonedToUtc(date, timing.startTime, timeZone);
        const windowEnd = zonedToUtc(date, timing.endTime, timeZone);

        for (
            let start = windowStart.getTime();
            start + durationMs <= windowEnd.getTime();
            start += durationMs
        ) {
            slots.push({
                startAt: new Date(start),
                endAt: new Date(start + durationMs),
            });
        }
    }

    return slots.sort((a, b) => a.startAt - b.startAt);
};

const assertBookableDate = (date) => {
    if (!isValidDateString(date)) {
        throw httpError("date must be in YYYY-MM-DD format", 400);
    }
};

// Free, future slots for one day.
const getAvailableSlots = async (doctor, date, now = new Date()) => {
    assertBookableDate(date);

    const slots = generateSlots(doctor, date);

    if (slots.length === 0) {
        return [];
    }

    const held = await Appointment.find({
        doctorId: doctor._id,
        appointmentDate: {
            $gte: slots[0].startAt,
            $lte: slots[slots.length - 1].startAt,
        },
        status: { $in: ["PENDING", "CONFIRMED"] },
    }).select("appointmentDate");

    const heldTimes = new Set(
        held.map((appointment) => appointment.appointmentDate.getTime())
    );
    const latest = now.getTime() + BOOKING_WINDOW_DAYS * 86400000;

    return slots.filter(
        (slot) =>
            slot.startAt.getTime() > now.getTime() &&
            slot.startAt.getTime() <= latest &&
            !heldTimes.has(slot.startAt.getTime())
    );
};

// Throws unless `startAt` is exactly one of the doctor's published slots
// and lies inside the booking window.
const assertIsBookableSlot = (doctor, startAt, now = new Date()) => {
    if (!(startAt instanceof Date) || Number.isNaN(startAt.getTime())) {
        throw httpError("Invalid appointment date", 400);
    }

    if (startAt.getTime() <= now.getTime()) {
        throw httpError("Appointment must be in the future", 400);
    }

    if (startAt.getTime() > now.getTime() + BOOKING_WINDOW_DAYS * 86400000) {
        throw httpError(
            `Appointments can be booked up to ${BOOKING_WINDOW_DAYS} days ahead`,
            400
        );
    }

    if (!doctor.consultationTimings?.length) {
        throw httpError(
            "This doctor has not published consultation timings yet",
            400
        );
    }

    const date = localDateOf(startAt, doctor.timeZone || "Asia/Kolkata");
    const isSlot = generateSlots(doctor, date).some(
        (slot) => slot.startAt.getTime() === startAt.getTime()
    );

    if (!isSlot) {
        throw httpError(
            "The selected time is not one of the doctor's available slots",
            400
        );
    }
};

module.exports = {
    BOOKING_WINDOW_DAYS,
    generateSlots,
    getAvailableSlots,
    assertIsBookableSlot,
};
