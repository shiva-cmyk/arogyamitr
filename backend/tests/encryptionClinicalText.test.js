const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Message = require("../src/modules/messages/message.model");
const Consultation = require("../src/modules/consultations/consultation.model");
const {
    connectTestDatabase,
    closeTestDatabase,
} = require("./helpers/db");

before(connectTestDatabase);
after(closeTestDatabase);

const id = () => new mongoose.Types.ObjectId();

describe("Free-text clinical content is encrypted at rest", () => {
    it("stores message bodies as ciphertext and reads them back as text", async () => {
        const message = await Message.create({
            appointmentId: id(),
            senderUserId: id(),
            senderRole: "PATIENT",
            recipientUserId: id(),
            body: "Chest pain got worse after lunch",
        });

        const raw = await mongoose.connection
            .collection("messages")
            .findOne({ _id: message._id });

        assert.match(raw.body, /^enc:/);
        assert.ok(!raw.body.includes("Chest pain"));

        const read = await Message.findById(message._id);
        assert.equal(read.body, "Chest pain got worse after lunch");
    });

    it("stores video consultation notes as ciphertext", async () => {
        const consultation = await Consultation.create({
            appointmentId: id(),
            patientId: id(),
            doctorId: id(),
            doctorNotes: "Suspected angina; ECG advised",
        });

        const raw = await mongoose.connection
            .collection("consultations")
            .findOne({ _id: consultation._id });

        assert.match(raw.doctorNotes, /^enc:/);

        const read = await Consultation.findById(consultation._id).lean();
        assert.equal(read.doctorNotes, "Suspected angina; ECG advised");
    });
});
