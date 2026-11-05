# Architecture and Product Decisions

The project owner asked Claude to make these calls on 4 Nov 2026. Each entry records the decision, why it was made, and what would change it. To reverse a decision, edit its entry and note the date.

## D1. Smartwatch data comes from an Expo (React Native) companion app (Phase 3)

**Decision:** Build a React Native app with Expo, sharing the API with the web app. It reads Google Health Connect on Android and HealthKit on iOS, and syncs in the background.

**Why:**
- A website cannot read either health store; only a native app can.
- Expo lets one JavaScript/React team ship both platforms.
- The Fitbit Web API shut down on 2 Nov 2026, so vendor cloud APIs are not a dependable path.

**Until then:** vitals can be entered manually, or pushed through the vitals API, so doctors can still use the feature.

## D2. The RandomForest "Normal/Abnormal" result is not shown to patients

**Decision:** Keep the model and its endpoint for internal evaluation, but never show its output to patients. Patient-facing insight will come from:
- lab reference ranges printed on the report itself,
- trends across reports, and
- plain-language explanations that cite the source values.

**Why:**
- The training data and labels are undocumented.
- A binary label over eight mixed features is not clinically actionable.
- A diagnostic-sounding output risks being regulated as a medical device by CDSCO.

**What would change it:** a documented dataset, a validation report, and a clearly defined intended use.

## D3. The two report modules merge into one `Report` model

**Decision:** `reports` becomes the single canonical model. It gains real file storage and an `analysis` section.
- `/api/medical-reports` keeps working but is marked deprecated.
- A migration script copies its records into `Report`.
- Its code is removed only after the owner approves.

**Why:** both modules describe the same thing — a patient's document. Keeping two invites the data to drift apart.

## D4. Verification: admins approve hospitals, hospitals approve their doctors

**Decision:**
- Add an `ADMIN` role. Admins cannot self-register; they are created with `npm run create-admin`.
- An admin verifies each hospital's registration.
- A verified hospital approves the doctors who say they work there. An admin can also approve doctors.
- Unverified hospitals receive no SOS and are not listed. Unverified doctors cannot be booked or write prescriptions.
- Changing a licence or registration number, or a doctor's hospital, resets verification.

**Why:**
- This mirrors real hospital credentialing: the hospital knows its staff.
- It keeps admin workload small while still blocking anonymous "doctors".

## D5. LLM provider: Gemini for now, behind a provider interface

**Decision:**
- Keep Gemini, but call it through one adapter so the provider can be swapped.
- Send the API key in a header, never in the URL.
- De-identify text before sending it.
- Call the LLM only if the patient has consented to AI processing.

**Why:** the existing integration works. Lock-in is avoided by the adapter, not by switching providers today.

## D6. Deployment: containerised, any cloud; MongoDB Atlas (Mumbai region)

**Decision:**
- Docker images for the backend, AI service and frontend.
- MongoDB Atlas in an Indian region, for data residency and latency.
- Object storage that speaks the S3 API (AWS S3 Mumbai, or a compatible service) for files.
- Local disk storage in development.

**Why:**
- No vendor lock-in.
- Keeps patient data in India, which is the conservative reading of DPDP.

## D7. Consent is explicit and scoped

**Decision:**
- A doctor sees a patient's records only through an active **access grant**.
- Each grant covers named scopes (profile, reports, prescriptions, appointments, vitals) and has an expiry.
- The patient can grant access while booking an appointment ("share my records with this doctor"), or at any time later, and can revoke it.
- Every read is written to an access log the patient can see.

**Why:**
- The DPDP Act requires specific, revocable consent.
- A visible access log builds trust, which incumbents lack.
- The scopes map onto ABDM consent artefacts later.

## D8. Times are stored in UTC; schedules use the clinic's time zone

**Decision:** Doctor schedules are written in local time (default `Asia/Kolkata`). Slots are converted to UTC for storage and comparison.

**Why:** avoids off-by-5:30 bugs between server, database and browsers.

## D9. FHIR export follows the NRCeS ABDM profiles; only a verified ABHA is an identifier

_Made 5 Nov 2026 while building ABDM readiness (P5-4). See [ABDM_INTEGRATION.md](ABDM_INTEGRATION.md)._

**Decision:**
- Records are exported as FHIR R4 document Bundles shaped to the NRCeS IG v6.5.0 profiles (PrescriptionRecord, DiagnosticReportRecord, OPConsultRecord, WellnessRecord). The API returns one `collection` Bundle with a document per record, the same unit ABDM uses for a care context.
- Resource ids are HMAC-derived UUIDs (`FHIR_ID_SECRET`): stable across exports, never our database ids.
- AI-read lab values are exported only when they were found in the document text. Values the patient hasn't confirmed are `preliminary`. AI summaries and explanations are never exported (D2).
- A doctor's export includes only the record types their grant covers, and it is logged per scope.
- An ABHA counts as verified only after the ABDM OTP flow, a demographic match and the patient's confirmation.
  - A date-of-birth or gender mismatch blocks linking.
  - A name mismatch needs explicit acknowledgement.
  - A manually typed ABHA is stored as unverified, shown as such, and never exported or shared.
- ABDM integration stays off (503) until `ABDM_ENV`, `ABDM_CLIENT_ID` and `ABDM_CLIENT_SECRET` are set.

**Why:**
- ABDM certification requires the NRCeS profiles.
- A wrong ABHA would attach records to someone else's health ID.
- Stable ids let receivers update records instead of duplicating them.

**What would change it:** a new NRCeS IG version, or NHA guidance on demographic matching.
