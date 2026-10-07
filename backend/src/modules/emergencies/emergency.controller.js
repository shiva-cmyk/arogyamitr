const {
    createEmergency,
    getMyEmergencies,
    getEmergencyById,
    cancelEmergency,
    findNearbyHospitals,
    respondToEmergency,
} = require("./emergency.service");
const create = async (req, res, next) => {
    try {
        const emergency = await createEmergency(req.user.userId, req.body);

        res.status(201).json({
            success: true,
            message: "Emergency request created successfully",
            data: emergency,
        });
    } catch (error) {
        next(error);
    }
};

const getMine = async (req, res, next) => {
    try {
        const emergencies = await getMyEmergencies(req.user.userId);

        res.status(200).json({
            success: true,
            message: "Emergency requests fetched successfully",
            data: emergencies,
        });
    } catch (error) {
        next(error);
    }
};

const getOne = async (req, res, next) => {
    try {
        const emergency = await getEmergencyById(
            req.user.userId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Emergency request fetched successfully",
            data: emergency,
        });
    } catch (error) {
        next(error);
    }
};

const cancel = async (req, res, next) => {
    try {
        const emergency = await cancelEmergency(
            req.user.userId,
            req.params.id,
            req.body.reason
        );

        res.status(200).json({
            success: true,
            message: "Emergency request cancelled successfully",
            data: emergency,
        });
    } catch (error) {
        next(error);
    }
};



const getNearbyHospitals = async (req, res, next) => {
    try {
        const hospitals = await findNearbyHospitals(
            req.user.userId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Nearby hospitals fetched successfully",
            data: hospitals,
        });
    } catch (error) {
        next(error);
    }
};


const respond = async (req, res, next) => {
    try {
        const emergency = await respondToEmergency(
            req.user.userId,
            req.params.id,
            req.body.action
        );

        res.status(200).json({
            success: true,
            message: `Emergency ${req.body.action.toLowerCase()}ed successfully`,
            data: emergency,
        });
    } catch (error) {
        next(error);
    }
};
module.exports = {
    create,
    getMine,
    getOne,
    cancel,
    getNearbyHospitals,
    respond,
};