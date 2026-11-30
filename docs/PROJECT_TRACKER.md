# Arogya Mitra: Project Tracker

Status key: ✅ Done and verified · 🟡 Partial · 🔴 Not started · ⏸ Blocked on a decision

A feature is ✅ only when it is implemented **and** covered by a passing test or a recorded manual check.

_Last updated: 5 Nov 2026. All phases are built and merged. What remains needs outside resources (device testing, provider accounts, ABDM certification, clinical and legal review) or is listed as 🟡/🔴 below. Tests: backend 445+, AI service 30 (+2 expected failures), mobile 155, frontend lint, i18n and build checks. The baseline table reflects the initial audit._

## Existing features (baseline audit)

| Area | Feature | Status | Notes |
|---|---|---|---|
| Auth | Register / login / me (JWT) | 🟡 | Works. Self-registration as doctor or hospital is unverified (C5); token kept in localStorage (C12). |
| Auth | Role-based route guards | ✅ | `authorizeRoles` on every route. |
| Patient | Profile create / read / update | 🟡 | Mass-assignment bug (C6). |
| Doctor | Profile create / read / update | 🟡 | Mass-assignment bug (C6); `isVerified` not enforced. |
| Hospital | Profile create / read / update | 🟡 | Same as doctor. |
| Appointments | Book, list, status state machine | 🟡 | No doctor search, no slots, exact-time-only double-booking check. |
| Prescriptions | Create after completed appointment, patient view, status | 🟡 | The doctor cannot list their own prescriptions. |
| Reports | File metadata CRUD (`/api/reports`) | 🟡 | No real upload; duplicates `medicalReports`. |
| Medical reports | AI-analysis record (`/api/medical-reports`) | 🟡 | Never sent to the AI service. |
| Emergency | Create SOS, nearby hospitals, select hospital | 🟡 | Works for the patient. |
| Emergency | Hospital accept / reject | 🔴 | Unsafe: reject cancels the SOS (C2), any hospital can accept (C3), no hospital inbox (C4). |
| Ambulance | Register, assign, dispatch, location, status | 🟡 | Not atomic (C8); location is posted by the hospital account, not a driver. |
| Realtime | Socket rooms per emergency, live location and status | 🟡 | No authentication (C1). |
| Frontend | Patient login + live emergency map + timeline | 🟡 | Only screen; timeline doesn't update live. |
| AI | Feature extractor (regex) | 🔴 | Misreads values, e.g. HDL as total cholesterol (C9). |
| AI | RandomForest Normal/Abnormal | ⏸ | Training data provenance unknown (C10); decision 2. |
| AI | Reference-range validator | ✅ | Unit-aware; returns `NOT_EVALUATED` when it can't compare. |
| AI | Previous vs current comparison | 🟡 | Only the 8 model features. |
| AI | Gemini diet plan | 🟡 | Works when the key is set. API key in URL, no consent record (C11). |
| Infra | Tests / CI / Docker / README | 🔴 | None. |
| Repo | .gitignore / venv | 🔴 | ~5,300 venv files staged; `.gitignore` malformed (C7). |

## Phase 0: Foundation and safety fixes

Run the tests with `cd backend && npm test` (30 tests) and `cd ai-service && python -m pytest` (14 passed + 2 expected failures).

| ID | Task | Status | Evidence |
|---|---|---|---|
| P0-1 | Fix `.gitignore`, unstage venv, add `ai-service/requirements.txt` | ✅ | The venv is no longer staged and is ignored. `requirements.txt` and `requirements-dev.txt` added. |
| P0-2 | Backend test harness and AI test harness | ✅ | Backend: `node:test` + Supertest + in-memory MongoDB 8. Jest was dropped because the new MongoDB driver fails inside its sandbox. AI: pytest. |
| P0-3 | Socket.IO JWT authentication + room authorisation | ✅ | `tests/socket.test.js`: no token or a bad token is refused; strangers and other hospitals cannot join; the patient receives status updates. |
| P0-4 | Field allow-lists on profile create/update | ✅ | `tests/profiles.test.js`. Also fixed: doctor create skipped required-field checks (500 error), `hospitalId` wasn't checked, and hospital location wasn't validated. |
| P0-5 | Doctor/hospital verification gate + `ADMIN` role | ✅ | DECISIONS D4. `tests/verification.test.js`: admins (created with `npm run create-admin`) verify hospitals, and verified hospitals verify their own doctors. Unverified hospitals get no SOS; unverified doctors can't be booked or prescribe. Changing licence, registration or hospital resets verification. |
| P0-6 | Emergency: scoped accept, reject falls through, hospital inbox + socket notify | ✅ | `tests/emergency.test.js`. A new SOS is routed to the nearest hospital automatically. Rejection moves it to the next hospital, or sets `NO_HOSPITAL_AVAILABLE` and keeps it open. New `GET /api/emergencies/hospital/inbox` and `emergency:incoming` socket event. |
| P0-7 | Atomic emergency/ambulance transitions; cancel frees the ambulance | ✅ | Every transition only applies if the record is still in the expected state, with rollback if not. Tests cover double accept, double assign, skipped steps, the full journey, and cancel freeing the ambulance. |
| P0-8 | Frontend env config, login rate limit, password policy | ✅ | `VITE_API_URL`. Login/register limited to 10 per 15 minutes (checked by hand: 11th → 429); SOS creation is exempt from the general limit. Passwords need 8–72 characters with a letter and a digit. Server refuses to start if `JWT_SECRET` is under 32 characters. Socket status events now carry timestamps, so the timeline updates live. |

## Phase 1: Core journeys

| ID | Task | Status | Evidence |
|---|---|---|---|
| P1-1 | Doctor/hospital search (specialty, city, distance) | ✅ | `tests/discovery.test.js`: public, paginated, verified-only. Hospitals sort nearest-first with `distanceKm`. Free text is regex-escaped. |
| P1-2 | Time-slot booking | ✅ | `tests/appointments.test.js`: `GET /api/doctors/:id/slots?date=`. Schedules are in the clinic's time zone, stored as UTC (D8). Only published slots can be booked. A unique index makes simultaneous bookings resolve to exactly one 201 and one 409. Cancelling frees the slot. Status updates are guarded against races. |
| P1-3 | File upload + storage + secure download | ✅ | `tests/reports.test.js`: `POST /api/reports/upload`. PDF, PNG and JPEG are detected from the file's own bytes; 10 MB limit; SHA-256 checksum. The authenticated download sends `no-store` and is open to the owner or a consented doctor, and doctor downloads are logged. Storage sits behind an interface (local disk now, S3 later). |
| P1-4 | Merge report modules | ✅ | D3. `Report` is the single report model. Legacy records are copied automatically at server start (idempotent; also `npm run migrate:medical-reports`). The old endpoint was retired on 24 Nov 2026 with owner approval and now returns 410 Gone pointing to `/api/reports`. `tests/legacyReports.test.js`. |
| P1-5 | Consent/sharing model + access audit log | ✅ | D7. `tests/consents.test.js`: scoped, expiring, revocable grants; repeat grants merge; opt-in "share my records" at booking; the patient can see their access log. |
| P1-6 | Doctor patient view (with consent) | ✅ | `GET /api/doctors/patients` and `/patients/:id` return only the granted sections, and each view is logged. |
| P1-7 | Notifications + reminders | ✅ | `tests/notifications.test.js`: notifications are stored and pushed live to `user:<id>`, for appointments, prescriptions, record sharing, SOS (critical, with a 108/112 fallback) and verification. The 24h/1h reminder sweep is claimed atomically, so it is safe on several servers. Email/SMS/push channels are not built yet. |
| P1-8 | Frontend rebuild: router, design system, role dashboards | ✅ | React Router + React Query + design tokens (light/dark), lazy-loaded role areas (main bundle 386 kB). Patient: home, doctor search + slot booking, appointments, reports, prescriptions, privacy & sharing, profile, health, SOS with live tracking. Doctor: today, appointments, prescription writer, patients + consented record, vital alerts, profile + weekly hours. Hospital: real-time emergency console, ambulances, appointments, doctor verification, profile. Admin: verification queues. Lint and build pass. Checked in the browser against `npm run demo`, including a live SOS appearing on the hospital console and being accepted, and no horizontal overflow at 375 px. |
| P1-9 | Visual identity, light/dark themes, quick search | ✅ | D19. Token-based "peacock and marigold" design system; light, dark and follow-device themes with no flash on load; animated theme switch; redesigned sign-in, shell, dashboards; Ctrl+K quick search; translated in English, Hindi and Telugu. Checked in the browser in both themes at desktop and 375 px. |

## Phase 2: AI

| ID | Task | Status | Notes |
|---|---|---|---|
| P2-1 | PDF/OCR ingestion → structured lab values → patient confirmation | ✅ | `ai-service/app/services/document_extractor.py`: text PDFs are read locally and identifiers redacted before the LLM sees anything; scans and photos need separate image consent. The LLM only transcribes into a strict JSON schema; flags are computed by code against the lab's printed range, and values not found in the source are marked unverified. The patient corrects and confirms values in the UI. Tests: `tests/test_document_extractor.py`, `backend/tests/analysis.test.js`. |
| P2-2 | Replace regex extractor; RandomForest internal-only | ✅ | The new pipeline replaces the regex extractor for patient-facing results. Canonical test codes never confuse HDL with total cholesterol. The RandomForest endpoints remain internal only (D2). |
| P2-3 | Backend ↔ AI async analysis jobs | ✅ | `POST /api/reports/:id/analyze` returns 202 and runs PENDING → PROCESSING → COMPLETED/FAILED in-process, with state in MongoDB. Interrupted jobs are re-queued at startup. The patient is notified either way. Calls to the AI service carry a shared `X-Internal-Token`. |
| P2-4 | Longitudinal trends + multilingual explanations | ✅ | Trends: `GET /api/reports/trends`, charts with reference bands; doctors see them with REPORTS consent. Explanations and summaries, the whole web and mobile UI, notifications and SMS are in English, Hindi and Telugu (D17). Translations still need native clinical review before launch. |
| P2-5 | Doctor pre-consult summary | ✅ | `GET /api/doctors/patients/:id/summary`: built by code, no AI (D2). Covers conditions, current medicines with adherence, open vital alerts and latest vitals, out-of-range lab trends, and the last visit with its diagnosis. Each section appears only if consent covers it (`null` = not shared); every view is logged. Shown at the top of the doctor's patient record in all three languages. `tests/preConsultSummary.test.js`. |
| P2-6 | LLM privacy (key in header, de-identification, consent) | ✅ | One `llm.py` adapter with the key in the header; redaction; separate text and image consent (`PUT /api/patients/ai-consent`); the diet planner also moved onto the adapter. |

## Phase 3: Continuous monitoring

| ID | Task | Status | Notes |
|---|---|---|---|
| P3-1 | Vitals time-series model + batch ingest API | ✅ | `POST /api/vitals/batch` (up to 500 readings): physiological plausibility checks, a source and quality label on every reading, de-duplication by `externalId` on re-sync, and daily summaries in IST. `tests/vitals.test.js`. |
| P3-2 | Expo companion app (Health Connect / HealthKit) | 🟡 | `mobile/`: Expo SDK 58 patient app. Sign-in uses refresh tokens, plus SOS with live tracking, vitals, appointments, prescriptions, inbox and settings. Health Connect and HealthKit sync is incremental, de-duplicated and converts units; it runs in the background about every 15 min. Expo push via `/api/devices`. Mobile has 155 Jest tests and the Android/iOS bundles compile. **Not yet run on a real device or emulator** (see `mobile/README.md`). |
| P3-3 | Trend charts | ✅ | `components/TrendChart.jsx`: validated colour pair (dataviz), hover tooltip, reference band, table view. |
| P3-4 | Per-patient thresholds → alerts → doctor triage tasks | ✅ | Conservative defaults, or the doctor's own limits (VITALS consent required). Only fresh readings alert; repeats within 1 h are suppressed unless severity rises. Alerts go to the patient (critical alerts include 108/112) and to doctors who have vitals shared with them. Doctor worklist with acknowledgement. |
| P3-5 | Browser device connectivity | 🟡 | D18. "Connect a device" on web My health. **Web Bluetooth** (Chrome/Edge): heart rate, BP, pulse oximeter (spot-check + continuous), thermometer, scale, glucose meter (RACP stored records). Pure GATT parsers with byte-fixture tests (`frontend/tests/ble`, `npm run test:ble`, 54 tests, in CI). Streams are thinned per minute; readings carry a stable `externalId`; alerts show 108/112. **Cloud accounts** (`backend/src/modules/wearables`): Withings OAuth (encrypted tokens, refresh, notifications, 6-hourly poll) and Terra (widget, signed webhooks) for Garmin/Fitbit/Oura/Polar/Whoop and more. Both go through the vitals ingest; included in the DPDP export and erased with the account. `tests/wearables.test.js` (23, against fake provider servers). Browser-checked against the demo with a simulated Bluetooth device (BP 148/92 pulse 80, SpO₂ 87 → critical alert) in en/hi/te at 375 px and desktop. **Not yet tried with real devices or live Withings/Terra accounts**; parts of the provider payloads are unverified (D18). |

## Phase 4: Emergency v2

| ID | Task | Status |
|---|---|---|
| P4-1 | Escalating multi-hospital fan-out with timeouts | ✅ | D10. An unanswered offer moves on after 60 s; the search widens 10 → 25 → 50 km; CARDIAC/BREATHING/UNCONSCIOUS cases prefer hospitals with free ICU beds; every move is a guarded write. `tests/escalation*.test.js`. Verified live: two timeouts, then the next hospital. |
| P4-2 | SOS Medical Packet | ✅ | The hospital console and driver app show the patient's name, age/gender, blood group, allergies (highlighted), conditions and emergency contacts the moment an SOS arrives. An SOS raised by a guardian is labelled "raised by X for Y". |
| P4-3 | Ambulance driver role + device GPS | ✅ | D11. The hospital creates one DRIVER login per ambulance. The `/driver` app has status buttons, navigation and automatic GPS. Socket access is only for the driver's own job. |
| P4-4 | ETA, SMS to emergency contacts, 108/112 fallback | ✅ | D12. SMS adapter (console, MSG91 or Twilio) texts the emergency contact when the SOS is raised, accepted, dispatched, or no hospital is found; messages are in the patient's language. ETA is a labelled straight-line estimate. 108/112 is shown at all times. A road-routing ETA and an offline/SMS SOS are not built. |
| P4-5 | Hospital operations dashboard | 🟡 | The emergency console has a live capacity panel (ER/ICU beds, accepting toggle), answer countdowns, the fleet and ETAs. No historical analytics such as response-time reports yet. |

## Phase 5: Connected care and scale

| ID | Task | Status |
|---|---|---|
| P5-1 | Chat + video consults with telemedicine guardrails | 🟡 | D15. Peer-to-peer WebRTC over authenticated sockets, a strict join window, recorded consent and identity check. Server-enforced List O/A/B/Prohibited rules. Per-appointment messaging (encrypted at rest). Verified with two browser tabs and simulated media. **Needs real-device and network testing plus a TURN server** before launch. |
| P5-2 | Medication adherence | ✅ | D13. Schedules are created from prescriptions (frequency and duration parsing), reminders are sent once, doses missed after 2 h are marked MISSED, and adherence % is shown to the patient and to doctors with consent. `tests/medications.test.js`. |
| P5-3 | Family/caregiver profiles | ✅ | D14. Scoped caregiver invitations with revocation and logging; caregivers receive SOS, vital and missed-dose alerts. Guardians manage dependants via `X-Acting-For`, including raising an SOS on their behalf. `tests/caregivers.test.js`. |
| P5-4 | ABDM M1–M3 | 🟡 | FHIR R4 export in NRCeS profiles (Prescription, DiagnosticReport, OPConsult, Wellness records), ABHA linking by OTP behind an ABDM adapter (off until credentials are set), manual unverified ABHA entry, HFR/HPR ids. Sandbox certification, HIP callbacks (M2) and HIU consent flow (M3) are still to do: see [ABDM_INTEGRATION.md](ABDM_INTEGRATION.md). |
| P5-5 | Docker, CI, monitoring, encryption, DPDP runbook | ✅ | Docker + compose + CI. Rotating sessions with reuse detection; lockout; password reset. AES-256-GCM field encryption. DPDP export and erasure (7-day cooling-off). Daily retention purge. JSON logs, request ids, `/api/metrics`, `/api/health/ready`. `docs/SECURITY.md` breach runbook. MFA and KMS-managed keys are not built. |

## Decisions

All six open decisions were made on 4 Nov 2026 at the owner's request. See [DECISIONS.md](DECISIONS.md).
