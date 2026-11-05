# Arogya Mitra: Project Tracker

Status key: ✅ Done and verified · 🟡 Partial · 🔴 Not started · ⏸ Blocked on a decision

A feature is ✅ only when it is implemented **and** covered by a passing test or a recorded manual check.

_Last updated: 4 Nov 2026. Phases 0 and 1 are complete (except removing the legacy report module, which needs approval). Phase 2 is mostly done. The Phase 3 backend and web UI are done; the mobile app is next. Backend: 101 tests; AI service: 21 passed + 2 expected failures. The baseline table reflects the initial audit._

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
| P1-4 | Merge report modules | 🟡 | D3. `Report` is now canonical, with an `analysis` section. `npm run migrate:medical-reports` (dry run by default) copies legacy records. `/api/medical-reports` still works but sends a `Deprecation` header. Removing it needs owner approval. |
| P1-5 | Consent/sharing model + access audit log | ✅ | D7. `tests/consents.test.js`: scoped, expiring, revocable grants; repeat grants merge; opt-in "share my records" at booking; the patient can see their access log. |
| P1-6 | Doctor patient view (with consent) | ✅ | `GET /api/doctors/patients` and `/patients/:id` return only the granted sections, and each view is logged. |
| P1-7 | Notifications + reminders | ✅ | `tests/notifications.test.js`: notifications are stored and pushed live to `user:<id>`, for appointments, prescriptions, record sharing, SOS (critical, with a 108/112 fallback) and verification. The 24h/1h reminder sweep is claimed atomically, so it is safe on several servers. Email/SMS/push channels are not built yet. |
| P1-8 | Frontend rebuild: router, design system, role dashboards | ✅ | React Router + React Query + design tokens (light/dark), lazy-loaded role areas (main bundle 386 kB). Patient: home, doctor search + slot booking, appointments, reports, prescriptions, privacy & sharing, profile, health, SOS with live tracking. Doctor: today, appointments, prescription writer, patients + consented record, vital alerts, profile + weekly hours. Hospital: real-time emergency console, ambulances, appointments, doctor verification, profile. Admin: verification queues. Lint and build pass. Checked in the browser against `npm run demo`, including a live SOS appearing on the hospital console and being accepted, and no horizontal overflow at 375 px. |

## Phase 2: AI

| ID | Task | Status | Notes |
|---|---|---|---|
| P2-1 | PDF/OCR ingestion → structured lab values → patient confirmation | ✅ | `ai-service/app/services/document_extractor.py`: text PDFs are read locally and identifiers redacted before the LLM sees anything; scans and photos need separate image consent. The LLM only transcribes into a strict JSON schema; flags are computed by code against the lab's printed range, and values not found in the source are marked unverified. The patient corrects and confirms values in the UI. Tests: `tests/test_document_extractor.py`, `backend/tests/analysis.test.js`. |
| P2-2 | Replace regex extractor; RandomForest internal-only | ✅ | The new pipeline replaces the regex extractor for patient-facing results. Canonical test codes never confuse HDL with total cholesterol. The RandomForest endpoints remain internal only (D2). |
| P2-3 | Backend ↔ AI async analysis jobs | ✅ | `POST /api/reports/:id/analyze` returns 202 and runs PENDING → PROCESSING → COMPLETED/FAILED in-process, with state in MongoDB. Interrupted jobs are re-queued at startup. The patient is notified either way. Calls to the AI service carry a shared `X-Internal-Token`. |
| P2-4 | Longitudinal trends + multilingual explanations | ✅ | Trends: `GET /api/reports/trends`, charts with reference bands; doctors see them with REPORTS consent. Explanations and summaries, the whole web and mobile UI, notifications and SMS are in English, Hindi and Telugu (D17). Translations still need native clinical review before launch. |
| P2-5 | Doctor pre-consult summary | 🔴 |
| P2-6 | LLM privacy (key in header, de-identification, consent) | ✅ | One `llm.py` adapter with the key in the header; redaction; separate text and image consent (`PUT /api/patients/ai-consent`); the diet planner also moved onto the adapter. |

## Phase 3: Continuous monitoring

| ID | Task | Status | Notes |
|---|---|---|---|
| P3-1 | Vitals time-series model + batch ingest API | ✅ | `POST /api/vitals/batch` (up to 500 readings): physiological plausibility checks, a source and quality label on every reading, de-duplication by `externalId` on re-sync, and daily summaries in IST. `tests/vitals.test.js`. |
| P3-2 | Expo companion app (Health Connect / HealthKit) | 🔴 | D1 decided: Expo. |
| P3-3 | Trend charts | ✅ | `components/TrendChart.jsx`: validated colour pair (dataviz), hover tooltip, reference band, table view. |
| P3-4 | Per-patient thresholds → alerts → doctor triage tasks | ✅ | Conservative defaults, or the doctor's own limits (VITALS consent required). Only fresh readings alert; repeats within 1 h are suppressed unless severity rises. Alerts go to the patient (critical alerts include 108/112) and to doctors who have vitals shared with them. Doctor worklist with acknowledgement. |

## Phase 4: Emergency v2

| ID | Task | Status |
|---|---|---|
| P4-1 | Escalating multi-hospital fan-out with timeouts | 🔴 |
| P4-2 | SOS Medical Packet | 🔴 |
| P4-3 | Ambulance driver role + device GPS | 🔴 |
| P4-4 | ETA, SMS to emergency contacts, 108/112 fallback | 🔴 |
| P4-5 | Hospital operations dashboard | 🔴 |

## Phase 5: Connected care and scale

| ID | Task | Status |
|---|---|---|
| P5-1 | Chat + video consults with telemedicine guardrails | 🔴 |
| P5-2 | Medication adherence | 🔴 |
| P5-3 | Family/caregiver profiles | 🔴 |
| P5-4 | ABDM M1–M3 | 🟡 | FHIR R4 export in NRCeS profiles (Prescription, DiagnosticReport, OPConsult, Wellness records), ABHA linking by OTP behind an ABDM adapter (off until credentials are set), manual unverified ABHA entry, HFR/HPR ids. Sandbox certification, HIP callbacks (M2) and HIU consent flow (M3) are still to do: see [ABDM_INTEGRATION.md](ABDM_INTEGRATION.md). |
| P5-5 | Docker, CI, monitoring, encryption, DPDP runbook | 🟡 | Docker images (non-root, health checks), `docker-compose.yml`, nginx with SPA routing and security headers, and GitHub Actions CI are done. Monitoring, field-level encryption and the DPDP runbook are still to do. |

## Decisions

All six open decisions were made on 4 Nov 2026 at the owner's request. See [DECISIONS.md](DECISIONS.md).
