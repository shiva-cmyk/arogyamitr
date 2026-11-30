const express = require("express");

const {
    inviteCaregiver,
    listMyCaregivers,
    listInvitationsForMe,
    respondToInvitation,
    revokeLink,
    listPeopleICareFor,
    getPerson,
    getPersonSection,
    listDependants,
    createDependant,
    updateDependant,
} = require("./caregiver.service");

const { authenticate } = require("../../middleware/authMiddleware");
const { authorizeRoles } = require("../../middleware/roleMiddleware");
const { respondWith } = require("../../utils/respondWith");

// Mounted at /api/caregivers. Always about the signed-in account itself:
// X-Acting-For is not applied here (see middleware/actingFor.js).
const router = express.Router();

router.use(authenticate, authorizeRoles("PATIENT"));

const created = (handler, message) => async (req, res, next) => {
    try {
        res.status(201).json({ success: true, message, data: await handler(req) });
    } catch (error) {
        next(error);
    }
};

// My caregivers (as the person cared for).
router.get("/", respondWith((req) => listMyCaregivers(req.user.userId)));

// { email, relationship?, scopes: [...], durationDays? (omit/null = no expiry) }
router.post(
    "/invitations",
    created((req) => inviteCaregiver(req.user.userId, req.body), "Invitation sent")
);

// Invitations sent to me.
router.get("/invitations", respondWith((req) => listInvitationsForMe(req.user.userId)));

router.put(
    "/invitations/:id/accept",
    respondWith((req) => respondToInvitation(req.user.userId, req.params.id, "accept"))
);

router.put(
    "/invitations/:id/decline",
    respondWith((req) => respondToInvitation(req.user.userId, req.params.id, "decline"))
);

// Either side ends a link (also cancels a pending invitation).
router.put("/links/:id/revoke", respondWith((req) => revokeLink(req.user.userId, req.params.id)));

// People I care for.
router.get("/people", respondWith((req) => listPeopleICareFor(req.user.userId, req.ip)));

router.get(
    "/people/:patientId",
    respondWith((req) => getPerson(req.user.userId, req.params.patientId, req.ip))
);

// :section is vitals | alerts | medications | appointments | emergencies
router.get(
    "/people/:patientId/:section",
    respondWith((req) =>
        getPersonSection(req.user.userId, req.params.patientId, req.params.section, req.query, req.ip)
    )
);

// Dependants whose profiles I manage.
router.get("/dependants", respondWith((req) => listDependants(req.user.userId)));

router.post(
    "/dependants",
    created((req) => createDependant(req.user.userId, req.body), "Dependant added")
);

router.put(
    "/dependants/:patientId",
    respondWith((req) => updateDependant(req.user.userId, req.params.patientId, req.body))
);

module.exports = router;
