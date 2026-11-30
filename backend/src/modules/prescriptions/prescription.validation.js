const { DRUG_LISTS } = require("../consultations/telemedicine.rules");

const validateCreatePrescription = (data) => {
    const errors = {};

    if (
        !data.appointmentId ||
        typeof data.appointmentId !== "string"
    ) {
        errors.appointmentId = "Appointment ID is required";
    }

    if (
        !data.patientId ||
        typeof data.patientId !== "string"
    ) {
        errors.patientId = "Patient ID is required";
    }

    if (
        !data.hospitalId ||
        typeof data.hospitalId !== "string"
    ) {
        errors.hospitalId = "Hospital ID is required";
    }

    if (
        !data.diagnosis ||
        typeof data.diagnosis !== "string" ||
        data.diagnosis.trim().length < 2
    ) {
        errors.diagnosis = "Diagnosis is required";
    }

    if (
        !Array.isArray(data.medicines) ||
        data.medicines.length === 0
    ) {
        errors.medicines =
            "At least one medicine is required";
    } else {
        data.medicines.forEach((medicine, index) => {
            if (
                !medicine ||
                !medicine.name ||
                typeof medicine.name !== "string" ||
                medicine.name.trim().length < 2
            ) {
                errors[`medicines[${index}].name`] =
                    "Medicine name is required";
            }

            if (
                !medicine.dosage ||
                typeof medicine.dosage !== "string"
            ) {
                errors[`medicines[${index}].dosage`] =
                    "Medicine dosage is required";
            }

            if (
                !medicine.frequency ||
                typeof medicine.frequency !== "string"
            ) {
                errors[`medicines[${index}].frequency`] =
                    "Medicine frequency is required";
            }

            if (
                !medicine.duration ||
                typeof medicine.duration !== "string"
            ) {
                errors[`medicines[${index}].duration`] =
                    "Medicine duration is required";
            }

            if (
                medicine.route !== undefined &&
                typeof medicine.route !== "string"
            ) {
                errors[`medicines[${index}].route`] =
                    "Medicine route must be a string";
            }

            if (
                medicine.instructions !== undefined &&
                typeof medicine.instructions !== "string"
            ) {
                errors[`medicines[${index}].instructions`] =
                    "Medicine instructions must be a string";
            }

            if (
                medicine?.drugList !== undefined &&
                !DRUG_LISTS.includes(medicine.drugList)
            ) {
                errors[`medicines[${index}].drugList`] =
                    `Drug list must be one of: ${DRUG_LISTS.join(", ")}`;
            }
        });
    }

    if (data.clinicalNotes !== undefined) {
        if (
            typeof data.clinicalNotes !== "string" ||
            data.clinicalNotes.length > 2000
        ) {
            errors.clinicalNotes =
                "Clinical notes must be a string with maximum 2000 characters";
        }
    }

    if (data.generalInstructions !== undefined) {
        if (
            typeof data.generalInstructions !== "string" ||
            data.generalInstructions.length > 2000
        ) {
            errors.generalInstructions =
                "General instructions must be a string with maximum 2000 characters";
        }
    }

    if (data.prescriptionDate !== undefined) {
        const prescriptionDate = new Date(
            data.prescriptionDate
        );

        if (Number.isNaN(prescriptionDate.getTime())) {
            errors.prescriptionDate =
                "Invalid prescription date";
        }
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

const validatePrescriptionStatusUpdate = (data) => {
    const errors = {};

    const allowedStatuses = [
        "COMPLETED",
        "CANCELLED",
    ];

    if (!data.status) {
        errors.status = "Status is required";
    } else if (!allowedStatuses.includes(data.status)) {
        errors.status =
            "Invalid prescription status";
    }

    return {
        isValid: Object.keys(errors).length === 0,
        errors,
    };
};

module.exports = {
    validateCreatePrescription,
    validatePrescriptionStatusUpdate,
};