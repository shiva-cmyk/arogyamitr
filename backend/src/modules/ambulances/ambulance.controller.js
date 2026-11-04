const {
    createAmbulance,
    getHospitalAmbulances,
    getAmbulanceById,
    assignAmbulanceToEmergency,
    dispatchAmbulance,
    updateAmbulanceLocation,
    updateEmergencyStatus,
} = require("./ambulance.service");
const create = async (req, res, next) => {
    try {
        const ambulance = await createAmbulance(
            req.user.userId,
            req.body
        );

        res.status(201).json({
            success: true,
            message: "Ambulance created successfully",
            data: ambulance,
        });
    } catch (error) {
        next(error);
    }
};

const getMine = async (req, res, next) => {
    try {
        const ambulances = await getHospitalAmbulances(
            req.user.userId
        );

        res.status(200).json({
            success: true,
            data: ambulances,
        });
    } catch (error) {
        next(error);
    }
};

const getOne = async (req, res, next) => {
    try {
        const ambulance = await getAmbulanceById(
            req.user.userId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            data: ambulance,
        });
    } catch (error) {
        next(error);
    }
};


const assign = async (req, res, next) => {
    try {
        const result = await assignAmbulanceToEmergency(
            req.user.userId,
            req.params.id,
            req.body.emergencyId
        );

        res.status(200).json({
            success: true,
            message: "Ambulance assigned to emergency successfully",
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

const dispatch = async (req, res, next) => {
    try {
        const result = await dispatchAmbulance(
            req.user.userId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: "Ambulance dispatched successfully",
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

const updateLocation = async (req, res, next) => {
    try {
        const ambulance = await updateAmbulanceLocation(
            req.user.userId,
            req.params.id,
            req.body.coordinates
        );

        res.status(200).json({
            success: true,
            message: "Ambulance location updated successfully",
            data: {
                ambulanceId: ambulance._id,
                currentLocation: ambulance.currentLocation,
                updatedAt: ambulance.updatedAt,
            },
        });
    } catch (error) {
        next(error);
    }
};
const updateStatus = async (req, res, next) => {
    try {
        const result = await updateEmergencyStatus(
            req.user.userId,
            req.params.id,
            req.body.status
        );

        res.status(200).json({
            success: true,
            message: "Emergency status updated successfully",
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    create,
    getMine,
    getOne,
    assign,
    dispatch,
    updateLocation,
    updateStatus,
};