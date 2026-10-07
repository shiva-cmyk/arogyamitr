const {
    createAmbulance,
    getHospitalAmbulances,
    getAmbulanceById,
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

module.exports = {
    create,
    getMine,
    getOne,
};