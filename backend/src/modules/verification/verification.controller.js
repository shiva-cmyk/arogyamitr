const {
    listHospitals,
    listDoctors,
    setHospitalVerification,
    listHospitalDoctors,
    setDoctorVerification,
} = require("./verification.service");

const getHospitals = async (req, res, next) => {
    try {
        const hospitals = await listHospitals(req.query);

        res.status(200).json({ success: true, data: hospitals });
    } catch (error) {
        next(error);
    }
};

const getDoctors = async (req, res, next) => {
    try {
        const doctors = await listDoctors(req.query);

        res.status(200).json({ success: true, data: doctors });
    } catch (error) {
        next(error);
    }
};

const verifyHospital = async (req, res, next) => {
    try {
        const hospital = await setHospitalVerification(
            req.user.userId,
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: `Hospital ${hospital.verificationStatus.toLowerCase()}`,
            data: hospital,
        });
    } catch (error) {
        next(error);
    }
};

const getMyHospitalDoctors = async (req, res, next) => {
    try {
        const doctors = await listHospitalDoctors(req.user.userId, req.query);

        res.status(200).json({ success: true, data: doctors });
    } catch (error) {
        next(error);
    }
};

const verifyDoctor = async (req, res, next) => {
    try {
        const doctor = await setDoctorVerification(
            req.user,
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: `Doctor ${doctor.verificationStatus.toLowerCase()}`,
            data: doctor,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getHospitals,
    getDoctors,
    verifyHospital,
    getMyHospitalDoctors,
    verifyDoctor,
};
