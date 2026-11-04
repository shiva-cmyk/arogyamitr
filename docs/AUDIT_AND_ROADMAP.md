# Arogya Mitra: Audit, Competitive Analysis and Product Roadmap

_Prepared 3 Nov 2026. This document reflects the state of the code on `master` at commit `a1f9877` plus the uncommitted changes in `ai-service/`._

---

## 1. What exists today

The project has three services:

| Service | Stack | Size | Status |
|---|---|---|---|
| `backend/` | Node.js, Express 5, Mongoose 9, Socket.IO, JWT | ~4,900 lines, 10 modules | Loads cleanly. Every module follows the same routes → controller → validation → service → model pattern. |
| `frontend/` | React 19, Vite 8, Leaflet | ~750 lines | Builds cleanly. It has only one screen: patient login, then live tracking of an active emergency. |
| `ai-service/` | FastAPI, scikit-learn RandomForest, Gemini API | ~1,060 lines | Imports cleanly. It is **not called by the backend yet**; only the health check is wired up. |

### 1.1 What works well

- **Consistent backend architecture.** Each module separates validation from service logic, errors carry a `statusCode` and go to one error handler, and responses use one envelope (`{success, message, data}`).
- **Role-based access.** `authenticate` + `authorizeRoles` are applied to every route. Services check ownership, for example "you can only update your own appointments".
- **Appointment state machine.** Allowed status transitions are defined per role in `appointment.service.js`.
- **Prescription rules.** A prescription needs a completed appointment, only one is allowed per appointment, and the patient, doctor and hospital must all match.
- **Emergency lifecycle.** Nine statuses, a timestamp for every step, geo-indexed hospitals (`2dsphere`), ambulance assignment and dispatch, and live location pushed over Socket.IO to an `emergency:<id>` room.
- **Patient tracking screen.** Live map with the ambulance and patient markers, distance, and a timeline.
- **Cautious AI design.**
  - The RandomForest never runs with guessed values.
  - Reference-range flags say `NOT_EVALUATED` when the units don't match.
  - The Gemini diet prompt has explicit guardrails and a medical notice.

  This is the right instinct for a medical product.

### 1.2 Critical issues (fix before building more)

| # | Severity | Issue | Where |
|---|---|---|---|
| C1 | 🔴 Security | **The Socket.IO server has no authentication.** Anyone who knows or guesses an emergency ID can join its room and watch a patient's live location and the ambulance position. | `backend/src/config/socket.js` |
| C2 | 🔴 Safety | **One hospital rejecting an SOS cancels the whole emergency.** `respondToEmergency` sets status `CANCELLED` on `REJECT`. A real emergency must fall back to the next hospital and never silently end. | `emergency.service.js` → `respondToEmergency` |
| C3 | 🔴 Security | **Any hospital can accept any open emergency.** `respond` doesn't check that the emergency was routed to that hospital. | same |
| C4 | 🔴 Safety | **Hospitals cannot see incoming emergencies.** No endpoint lists them and no socket event notifies them, so in practice nobody receives the SOS. | `emergency.routes.js` |
| C5 | 🔴 Security | **Anyone can register as `DOCTOR` or `HOSPITAL`** and immediately write prescriptions or accept emergencies. `isVerified` exists but is never checked anywhere. | `auth.validation.js`, `doctor.model.js`, `hospital.model.js` |
| C6 | 🔴 Security | **Mass assignment.** The profile create and update calls spread `req.body` (`{ userId, ...data }`, `$set: data`). A client can overwrite `userId`, or set `isVerified: true` on a doctor or hospital. | `patient/doctor/hospital.service.js` |
| C7 | 🟠 Repo hygiene | **About 5,300 Python virtualenv files are staged for commit** (`ai-service/new_argoya_mitra/`). The `.gitignore` itself was written with PowerShell syntax (`@"` … `"@ \| Set-Content`), so its first and last lines are junk, and the venv folder name isn't ignored. | `.gitignore`, git index |
| C8 | 🟠 Reliability | Emergency and ambulance updates are two separate `save()` calls with no transaction or atomic guard. Two hospitals accepting at the same moment, or a double-click on assign, can corrupt state. Cancelling an emergency also leaves the assigned ambulance stuck in `ASSIGNED`/`ON_TRIP`. | `ambulance.service.js`, `emergency.service.js` |
| C9 | 🟠 AI correctness | The regex feature extractor misreads real reports. I ran it on `"HDL: 42 mg/dL, Total Cholesterol: 210"` and it returned **cholesterol = 42**. Likewise, the ECG line `"Rate 72 bpm. PR: 160 ms"` yields **heart rate = 160**, because `pr` is an alias for pulse. The aliases `bs`, `tc` and `mass` are similarly risky. | `feature_extractor.py` |
| C10 | 🟠 AI validity | The RandomForest outputs a binary "Normal/Abnormal" from 8 mixed features (age, BMI, sugar, cholesterol, Hb, BP, HR, weight). The training data and labels are not documented, the `.pkl` (30 MB) is git-ignored so it can't be reproduced, and "Abnormal" is not clinically actionable. | `ai-service/app/models/` |
| C11 | 🟠 Privacy | Report text is sent to Gemini with the API key in the URL query string, and no record is kept of the patient's consent to third-party AI processing. | `diet_service.py` |
| C12 | 🟡 Security | JWT is stored in `localStorage` with a 7-day lifetime and no refresh or revocation. API URLs are hard-coded to `localhost:5000`. The rate limit is global, not specific to login. Password policy is length-only. | `frontend/src/auth.js`, `api.js`, `auth.service.js` |

### 1.3 Gaps and duplication

- **Two report modules.**
  - `reports/` handles file metadata, typed and with delete.
  - `medicalReports/` handles AI analysis fields.

  They describe the same thing. I propose merging them into one `MedicalRecord` with an `analysis` sub-document, keeping both route prefixes during migration. **I won't delete either without your approval.**
- **No file upload.** `fileUrl` is just a string the client supplies, and the backend has no storage (S3/GCS/local), no virus or mime checks, and no signed URLs. There's also no PDF or image text extraction (OCR) — the AI expects plain text.
- **Patients can't find doctors or hospitals.** There are no list or search endpoints, so a patient cannot obtain a `doctorId` to book with.
- **No time-slot model.** Double-booking is only checked on an exact timestamp match.
- **Doctors can't see patient history, reports or AI insights.** There's no consent or sharing model at all.
- **Missing features from your brief:**
  - Notifications and reminders
  - Chat and video consults
  - Wearables
  - Hospital dashboard
  - Ambulance-driver app
  - Medication adherence
  - Family profiles
  - Audit log
- **No tests** in any service, no `requirements.txt` for the AI service, an empty `README.md`, no Docker or CI setup.
- **Frontend:**
  - One 491-line `App.jsx` with inline styles and no router.
  - Only the patient role has a screen.
  - The default email `shiva.test@example.com` is hard-coded in the login form.
  - The timeline doesn't update live, because the socket status event carries no timestamps.

---

## 2. Competitive landscape (summary)

Full research notes with sources are in [COMPETITIVE_ANALYSIS.md](COMPETITIVE_ANALYSIS.md).

| Platform | Best at | Weakness / gap Arogya Mitra can exploit |
|---|---|---|
| Practo | Doctor discovery, booking, subscriptions | Transactional, with no continuous care. Users complain about billing and doctor no-shows. |
| Apollo 24\|7 | Hospital network, pharmacy, risk scoring | Its ambulance service is separate from the app. Users complain about delivery and refunds. |
| Tata 1mg | Pharmacy and labs, report digitisation | Explains each report in isolation. No monitoring and no emergency service. |
| Eka Care | ABDM-native PHR, strong lab-report parsing, doctor EMR and AI scribe | Records are stored but not acted on. No emergency service and no remote vitals loop. |
| Apple Health / Google Health Connect | Device data, on-device alerts (AFib, hypertension) | **Alerts stop at the consumer** — no Indian doctor or caregiver is in the loop. |
| RED.Health / 108 / 112 | Ambulance dispatch | **Responders get no medical context about the patient.** Private cover is metro-only and 108 quality varies by state. |
| ABDM / ABHA | 90+ crore IDs, 100+ crore linked records | Records are rarely used meaningfully by citizens. |

**The gap nobody fills:** a closed loop of _wearable signal → doctor triage → emergency dispatch with full medical context → hospital pre-arrival handover_, built on consent from the start.

Key constraints the roadmap must respect:

- **Smartwatches need a native mobile app.** A web app cannot read Apple HealthKit or Google Health Connect, so a companion app (React Native/Expo) is mandatory.
- **The Fitbit Web API shut down on 2 Nov 2026.**
- **Watch data is not clinical-grade.** Watches don't measure blood pressure; BP readings come from cuffs or manual entry. Every reading must carry a source and quality label.
- **DPDP Rules 2025.** Consent-manager provisions apply from **13 Nov 2026**, and most other obligations (notice, consent, safeguards, breach notification) from **13 May 2027**.
- **Telemedicine Practice Guidelines 2020.**
  - Only a registered practitioner may consult or prescribe; AI never can.
  - The drug-list rules (A/B/O/Prohibited) apply to e-prescriptions.
- **CDSCO draft software-as-a-medical-device guidance (Oct 2025).** AI that diagnoses or alerts could be regulated as a medical device. Position AI as informational and clinician-reviewed.

---

## 3. Product vision

> **Arogya Mitra: your health, watched over continuously, with a doctor and an ambulance one signal away.**

These principles drive every feature:

1. **Close the loop.** Every insight (a lab trend, a vitals anomaly, an SOS) must reach a human who can act on it. Insights that dead-end in a notification don't count.
2. **Consent is the product.** Patients see and control who sees what, for what purpose and until when, and every access is logged.
3. **Honest AI.** Every AI output shows its sources (which report, which value), its confidence and its limits, and is marked "for discussion with your doctor".
4. **Emergencies fail safe.** No path silently ends an SOS. Timeouts escalate, a 108/112 fallback is always one tap away, and the system degrades gracefully when offline.
5. **Know where the data came from.** Every reading is labelled as lab, clinical device, consumer wearable or self-reported.

### Signature differentiators

1. **Vitals-to-Doctor loop.** Patient-specific thresholds set by the doctor. A breach creates a triage task in the doctor's worklist, not just a phone notification.
2. **SOS Medical Packet.** Allergies, conditions, current medicines, last vitals, blood group and emergency contact go to the accepting hospital and the ambulance crew before arrival.
3. **Escalating SOS dispatch.** Requests fan out to nearby hospitals ranked by distance and capability. If nobody accepts within N seconds, the next tier is notified. The 108/112 call button is always visible, and emergency contacts are notified automatically.
4. **Longitudinal lab intelligence.** Values are normalised across labs and units into per-test trends ("HbA1c rose from 6.1 → 6.6 over 9 months"), with plain-language explanations in English, Hindi and Telugu.
5. **Family and caregiver mode.** Manage the health of dependants and elderly parents, with delegated, consented access.
6. **Consent centre.** Per-doctor and per-purpose sharing with expiry and an access log, designed to map onto ABDM consent artefacts later.

---

## 4. Roadmap

The phases are ordered by risk. Each phase ends with working, tested features.

### Phase 0: Foundation and safety fixes (~1 week)

| Task | Why |
|---|---|
| Fix the `.gitignore`, unstage the venv, add `requirements.txt` | Repo hygiene (C7) |
| Authenticate Socket.IO with a JWT; authorise room joins (patient owner, the assigned hospital, or the ambulance) | C1 |
| Allow-list fields in all profile create/update calls | C6 |
| Verification gate: doctors and hospitals start `PENDING_VERIFICATION`; add an `ADMIN` role and approval endpoint; clinical actions require `isVerified` | C5 |
| Emergency fixes: route-scoped accept, rejection falls through to the next hospital, hospital inbox endpoint + socket event, atomic state transitions, cancellation frees the ambulance | C2, C3, C4, C8 |
| Config from env (frontend API URL), a login-specific rate limit, a stronger password policy | C12 |
| Test harness: Jest + Supertest + mongodb-memory-server for the backend, pytest for the AI service; regression tests for every fix above | Safety net for everything that follows |

### Phase 1: Complete the core patient, doctor and hospital journeys (~2–3 weeks)

- **Doctor and hospital discovery.** Search by specialty, city and distance; only verified profiles are listed.
- **Bookable time slots** generated from doctor timings, with atomic booking.
- **Real file upload** (local disk in development, S3-compatible in production) with mime and size checks and signed download URLs. Merge the two report modules (with your approval).
- **Consent and sharing model.** The patient grants a doctor scoped, time-limited access, and every access is recorded in an audit log.
- **Doctor patient view**: history, reports, prescriptions and AI insights, available only with consent.
- **Notifications service**: in-app, socket and email, with appointment and medication reminders.
- **Frontend rebuild.** React Router, a component library or design system, a dashboard per role (patient, doctor, hospital, admin), responsive and accessible (WCAG AA), with clear medical disclaimers.

### Phase 2: AI that is actually useful (~2–3 weeks)

- **Ingestion pipeline.** PDF text extraction, OCR for images, then an LLM structured-extraction step producing `{test, value, unit, reference range}` per analyte, checked against the source text. The patient confirms values before they are saved.
- **Replace the regex extractor and handle the RandomForest carefully.** Keep it only if you can document its training data; otherwise retire it in favour of transparent rules (reference ranges + trends). **Your decision — see questions.**
- **Wire the backend to the AI service.** Run analysis as an async job (`PENDING → PROCESSING → COMPLETED/FAILED`) with retry.
- **Longitudinal trends and "what changed" summaries**, in plain language and multiple languages, with citations to the source report.
- **Diet and wellness plans** grounded in confirmed values, allergies and preferences.
- **Pre-consult summary for doctors.**
- **Privacy for AI calls.** Send the API key in a header, de-identify data before sending it to the LLM, and record the patient's consent for AI processing.

### Phase 3: Continuous monitoring (~3–4 weeks)

- **Vitals data model.** A time-series collection with source and quality tags; ingest through the API in batches.
- **Expo (React Native) companion app** that reads Google Health Connect (Android) and HealthKit (iOS) and syncs in the background. Manual entry and Bluetooth BP cuff / pulse-oximeter support.
- **Trend charts** (HR, SpO2, BP, sleep, steps, HRV) with daily and weekly aggregation.
- **Threshold rules per patient** (doctor-configurable), with alerts and doctor triage tasks. Clear wording such as "this is not a diagnosis".
- **Remote-monitoring worklist** for doctors.

### Phase 4: Emergency ecosystem v2 (~2 weeks)

- **Escalating multi-hospital fan-out** with timeouts, ranked by capability and distance.
- **SOS Medical Packet** shared with the accepting hospital and the crew.
- **Ambulance driver role / mobile view** that posts GPS from the device; the hospital account no longer posts it by hand.
- **ETA via a routing API**, automatic SMS to emergency contacts, and a one-tap 108/112 fallback.
- **Live hospital operations dashboard**: incoming SOS, fleet map, bed and ER availability.
- **Offline-tolerant SOS.** Queue the request and fall back to SMS when there is no data connection.

### Phase 5: Connected care and scale (ongoing)

- Chat and video consults (WebRTC / a managed SFU), with telemedicine-guideline guardrails on e-prescriptions.
- Medication adherence (schedules, reminders, refill nudges) and family / caregiver profiles.
- ABDM integration milestones M1 (ABHA), M2 (HIP) and M3 (HIU).
- Ops and production readiness:
  - Docker Compose and CI
  - Structured logging and monitoring
  - Backups
  - Field-level encryption for sensitive data
  - A data-retention policy and DPDP breach-response runbook

---

## 5. Decisions I need from you

These are listed in the tracker and repeated in chat. My recommendation is in **bold**.

1. **Mobile app.** Smartwatch data needs a native app. Should I add an **Expo React Native app**, or stay web-only (manual entry + vendor cloud APIs only)?
2. **RandomForest model.** Where did its training data come from? If unknown, **retire it from patient-facing output** and use transparent reference-range and trend logic instead.
3. **Merging the report modules.** **Merge `reports` + `medicalReports`** into one model (non-destructive migration)?
4. **Who approves doctors and hospitals?** **A platform `ADMIN` role**, or should hospitals approve their own doctors?
5. **LLM provider.** Keep Gemini, or switch? Either way, patient consent for AI processing will be recorded.
6. **Deployment target and database.** Is MongoDB Atlas your production database? Where will this be hosted?
