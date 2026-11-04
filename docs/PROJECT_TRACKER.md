# Arogya Mitra: Project Tracker

Status key: ✅ Done and verified · 🟡 Partial · 🔴 Not started · ⏸ Blocked on a decision

A feature is ✅ only when it is implemented **and** covered by a passing test or a recorded manual check.

_Last updated: 4 Nov 2026. Phase 0 is complete. Phase 1 backend is complete, the report-module merge is partial, and the frontend rebuild is next. Backend: 79 tests; AI service: 14 passed + 2 expected failures. The baseline table below reflects the initial audit._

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
| P1-8 | Frontend rebuild: router, design system, role dashboards | 🔴 | Next. The backend APIs it needs now exist. |

## Phase 2: AI

| ID | Task | Status | Notes |
|---|---|---|---|
| P2-1 | PDF/OCR ingestion → structured lab values → patient confirmation | 🔴 |
| P2-2 | Replace regex extractor; RandomForest internal-only | 🔴 | D2 decided: the model is not shown to patients. |
| P2-3 | Backend ↔ AI async analysis jobs | 🔴 |
| P2-4 | Longitudinal trends + multilingual explanations | 🔴 |
| P2-5 | Doctor pre-consult summary | 🔴 |
| P2-6 | LLM privacy (key in header, de-identification, consent) | 🔴 | D5 decided: Gemini behind an adapter. |

## Phase 3: Continuous monitoring

| ID | Task | Status | Notes |
|---|---|---|---|
| P3-1 | Vitals time-series model + batch ingest API | 🔴 |
| P3-2 | Expo companion app (Health Connect / HealthKit) | 🔴 | D1 decided: Expo. |
| P3-3 | Trend charts | 🔴 |
| P3-4 | Per-patient thresholds → alerts → doctor triage tasks | 🔴 |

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
| P5-4 | ABDM M1–M3 | 🔴 |
| P5-5 | Docker, CI, monitoring, encryption, DPDP runbook | 🔴 |

## Decisions

All six open decisions were made on 4 Nov 2026 at the owner's request. See [DECISIONS.md](DECISIONS.md).
