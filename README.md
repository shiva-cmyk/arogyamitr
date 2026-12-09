# Arogya Mitra

A connected healthcare platform that brings patients, doctors, hospitals and ambulance services together. It offers consent-based record sharing, appointment booking, AI-assisted report understanding and a safety-first SOS and ambulance workflow.

| Document | What it covers |
|---|---|
| [docs/AUDIT_AND_ROADMAP.md](docs/AUDIT_AND_ROADMAP.md) | Audit findings, product vision, phased roadmap |
| [docs/PROJECT_TRACKER.md](docs/PROJECT_TRACKER.md) | Status of every feature, with test evidence |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture and product decisions, and why |
| [docs/COMPETITIVE_ANALYSIS.md](docs/COMPETITIVE_ANALYSIS.md) | Market research and constraints |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, sessions, encryption and key rotation, DPDP rights, retention, breach runbook, observability |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Click-by-click guide to putting a public demo online for free (Render blueprint + MongoDB Atlas), and what the free tier cannot do |

## Architecture

```
frontend/    React 19 + Vite + React Router + React Query   Web app for patients, doctors, hospitals, admins
backend/     Node 20 + Express 5 + MongoDB (Mongoose 9) + Socket.IO
ai-service/  Python 3.11 + FastAPI   Report analysis, reference ranges, diet plans
```

- **Backend modules** live in `backend/src/modules/<name>/`, each split into `routes → controller → validation → service → model`. Services hold the business rules and throw errors that carry a `statusCode`; one error handler formats every response as `{ success, message, data | errors }`.
- **Realtime.**
  - Socket.IO requires a JWT (`auth: { token }`).
  - Each user automatically joins `user:<userId>`, which carries notifications.
  - Each hospital also joins `hospital:<hospitalId>`, which carries incoming SOS requests and its ambulances' live positions.
  - Each ambulance driver is joined to the `emergency:<id>` room of the job their ambulance is assigned to.
  - Joining `emergency:<id>` is authorised per emergency.
  - `consult:<appointmentId>` rooms carry WebRTC signalling for video consultations: only the appointment's patient and doctor, only for CONFIRMED VIDEO appointments, from 15 minutes before the slot until 60 minutes after it ends. Media is peer to peer (STUN, plus TURN when `TURN_URLS`/`TURN_SECRET` are set).
- **Languages.** The web and mobile apps, notifications, SMS and AI report explanations are available in English, हिन्दी and తెలుగు. Each user's choice is stored as `preferredLanguage` (`PUT /api/auth/preferences`). Translations live in `frontend/src/locales`, `mobile/src/locales` and `backend/src/i18n`; see `frontend/src/locales/README.md` and decision D17.
- **State changes are race-safe.** Every multi-step transition (SOS accept, ambulance assignment, appointment status, slot booking) is a conditional update guarded on the state it expects.

## Try it in 2 minutes (demo mode)

```bash
cd backend && npm install && npm run demo      # API on :5000, in-memory database with demo data
cd frontend && npm install && npm run dev      # web app on :5173
```

Sign in with any demo account; the password for all of them is `Demo@12345`.

| Account | What to try |
|---|---|
| `patient@demo.arogya` | My health (vitals, lab trends), Medicines (today's doses, adherence), book a doctor, upload a report, Privacy & sharing, SOS. In Family, "Act for Lakshmi" to manage her mother's care (book, vitals, medicines, SOS on her behalf) |
| `caregiver@demo.arogya` | Ravi, Asha's husband: Family shows Asha and Lakshmi with vitals, alerts, today's doses and any active SOS |
| `doctor@demo.arogya` | Video consultation with the demo patient (room open as soon as the demo starts), Today, a consented patient's record with vitals, trends and medicine adherence, the vital alert worklist, write a prescription (creates the patient's dose reminders) |
| `hospital@demo.arogya` | Emergency console (raise an SOS as the patient in another browser): answer countdown, live ER/ICU capacity, ETA; ambulances and driver logins; doctor verification |
| `driver@demo.arogya` | Driver app on a phone (`/driver`): the job assigned to ambulance TS09EA1000, big status buttons, Navigate, automatic GPS sharing |
| `admin@demo.arogya` | Hospital and doctor verification queues |

To watch an unanswered SOS escalate to the next hospital quickly, start the demo with `EMERGENCY_OFFER_TIMEOUT_SECONDS=15 npm run demo`. Text messages to the emergency contact are printed in the API log (`SMS_PROVIDER=console`).

Demo data lives in memory and resets every time the demo restarts. It never touches your real database.

To put the same demo online for other people, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): `render.yaml` deploys all three services on a free plan, and `npm run seed:demo` loads this dataset into a real MongoDB (it refuses to run without `ALLOW_DEMO_SEED=true`, and refuses again if the database already has accounts).

## Running locally

Prerequisites: Node 20+, Python 3.11, and a MongoDB 6+ connection string (for example, Atlas).

### Backend

```bash
cd backend
cp .env.example .env        # set MONGO_URI, JWT_SECRET (32+ chars) and FIELD_ENCRYPTION_KEY
npm install
npm run dev                 # http://localhost:5000/api/health
```

Existing databases created before field-level encryption: run `npm run encrypt:backfill` once (idempotent; `-- --dry-run` to preview). The same command re-encrypts after a key rotation (see [docs/SECURITY.md](docs/SECURITY.md)).

#### Backend configuration

Required in production:

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Signs access tokens; 32+ random characters |
| `FIELD_ENCRYPTION_KEY` | 32 random bytes, base64, for field-level encryption. Production refuses to start without it; development uses a throwaway key |
| `CLIENT_URL` | Web origins allowed by CORS and the refresh-cookie origin check (comma-separated) |

Optional:

| Variable | Default | Purpose |
|---|---|---|
| `FIELD_ENCRYPTION_KEY_ID` | `v1` | Id written into each encrypted value |
| `FIELD_ENCRYPTION_OLD_KEYS` | none | Retired keys still needed for reading, `v1:<base64>,…` |
| `ACCESS_TOKEN_TTL` | `15m` | Access token lifetime |
| `REFRESH_TOKEN_TTL` | `30d` | Session idle lifetime (renewed on each refresh) |
| `SESSION_MAX_AGE` | `90d` | Absolute session lifetime |
| `REFRESH_REUSE_GRACE` | `10s` | A just-rotated refresh token may be replayed this long, so concurrent tabs refreshing don't sign out |
| `COOKIE_SECURE` | `true` in production | `Secure` flag (and `__Secure-` name) on the refresh cookie |
| `REFRESH_COOKIE_SAMESITE` | `strict` | Set `none` only if the web app and API are on different sites |
| `TRUST_PROXY` | none | Proxy hops to trust (e.g. `1` behind a load balancer) |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCKOUT_MINUTES` | `5` / `15` | Per-account lockout |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | Reset link lifetime |
| `APP_URL` | first `CLIENT_URL` | Base URL for links in emails |
| `EMAIL_PROVIDER` | `console` | `console` (logs only), `resend` or `sendgrid` |
| `EMAIL_API_KEY` / `EMAIL_FROM` | none | Provider API key and sender |
| `ERASURE_COOLING_OFF_DAYS` | `7` | Wait before an account deletion runs |
| `REQUIRE_NOTICE_ACCEPTANCE` | `true` in production | Registration must send `acceptPrivacyNotice: true` |
| `LOG_LEVEL` / `LOG_FORMAT` | `info` / `json` in production | Structured logging |
| `METRICS_TOKEN` | none (disabled) | Bearer token for `GET /api/metrics` |
| `API_RATE_LIMIT` / `AUTH_RATE_LIMIT` / `PASSWORD_RESET_RATE_LIMIT` | `300` / `10` / `5` | Requests per IP per 15 minutes |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Graceful shutdown deadline |
| `AI_SERVICE_URL` / `AI_SERVICE_TOKEN` | `http://127.0.0.1:8000` | AI service location and shared secret |
| `UPLOAD_DIR` | `backend/uploads` | Local file storage |
| `PUBLIC_API_URL` | none | Public https URL of the API, for wearable webhooks and the Terra redirect |
| `WITHINGS_CLIENT_ID` / `WITHINGS_CLIENT_SECRET` / `WITHINGS_REDIRECT_URI` | none (off) | Withings account linking (D18); the redirect URI is `$PUBLIC_API_URL/api/wearables/withings/callback` |
| `TERRA_DEV_ID` / `TERRA_API_KEY` / `TERRA_WEBHOOK_SECRET` | none (off) | Terra (Garmin, Fitbit, Oura, Polar, Whoop and more); webhook at `$PUBLIC_API_URL/api/wearables/webhooks/terra` |

Create the first platform admin. Admins cannot self-register.

```bash
ADMIN_NAME="Ops Admin" ADMIN_EMAIL=ops@example.com ADMIN_PASSWORD='ChangeMe123' npm run create-admin
```

### AI service

```bash
cd ai-service
python -m venv new_argoya_mitra
new_argoya_mitra/Scripts/python -m pip install -r requirements-dev.txt
new_argoya_mitra/Scripts/python -m uvicorn app.main:app --port 8000
```

The trained model file `app/models/RandomForest_model.pkl` is not in git and must be copied in separately.

### Frontend

```bash
cd frontend
cp .env.example .env        # VITE_API_URL, defaults to http://localhost:5000
npm install
npm run dev
```

## Running with Docker (full stack)

```bash
cp .env.example .env        # set JWT_SECRET (32+ chars), FIELD_ENCRYPTION_KEY, AI_SERVICE_TOKEN, GEMINI_API_KEY
docker compose up --build   # web on :8080, API on :5000, MongoDB and AI service internal
```

The web container renders its Content-Security-Policy at start-up. `API_ORIGIN` (compose passes `PUBLIC_API_URL`) is allowed in `connect-src`, together with its `ws(s)://` form. Behind TLS, set `COOKIE_SECURE=true` and `TRUST_PROXY`.

The AI service isn't published to the host, and only the backend can call it (shared `AI_SERVICE_TOKEN`). Uploaded files and MongoDB data live in named volumes. CI (`.github/workflows/ci.yml`) runs every test suite, lints and builds the frontend, and builds the images.

## Tests

```bash
cd backend && npm test                                     # API + socket tests, in-memory MongoDB
cd ai-service && new_argoya_mitra/Scripts/python -m pytest
cd frontend && npm run lint && npm run test:i18n && npm run test:ble && npm run build
cd mobile && npx jest
```

The first backend run downloads a MongoDB 8 test binary (about 70 MB). Tests never touch your real database or `uploads/` folder.

## Key API surface

All endpoints are under `/api`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `PUT /auth/password`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm` (web: refresh token in an httpOnly cookie; apps: header `X-Client: mobile`, token in the body) |
| Privacy (DPDP) | `GET /privacy/export`, `POST /privacy/erasure-request`, `GET /privacy/requests`, `PUT /privacy/requests/:id/cancel` |
| Operations | `GET /health` (liveness), `GET /health/ready` (readiness), `GET /metrics` (Prometheus, `Bearer $METRICS_TOKEN`) |
| Directory (public) | `GET /doctors`, `GET /doctors/:id`, `GET /doctors/:id/slots?date=YYYY-MM-DD`, `GET /hospitals?lng=&lat=&radiusKm=&emergency=true`, `GET /hospitals/:id` |
| Appointments | `POST /appointments` (optional `shareRecords: true`, `mode: IN_PERSON \| VIDEO`), `GET /appointments/my`, `GET /appointments/doctor`, `PUT /appointments/:id/status` |
| Messages | `GET /appointments/:id/messages?before=&limit=`, `POST /appointments/:id/messages` (patient and doctor of the appointment; open from booking until 7 days after completion; 30/hour) |
| Video consultations | `GET /consultations/:appointmentId`, `GET /consultations/:appointmentId/ice-servers`, `POST .../consent` (patient), `POST .../identity`, `PUT .../notes`, `POST .../complete` (doctor). Signalling over Socket.IO: `consult:join`, `consult:signal`, `consult:leave` |
| Consent | `POST /consents`, `GET /consents`, `PUT /consents/:id/revoke`, `GET /consents/access-log`; doctors: `GET /doctors/patients`, `GET /doctors/patients/:patientId` |
| Reports | `POST /reports/upload` (multipart), `GET /reports/:id/file`, `GET /reports/my`, `DELETE /reports/:id` |
| Prescriptions | `POST /prescriptions`, `GET /prescriptions/my`, `PUT /prescriptions/:id/status` |
| Emergency | `POST /emergencies`, `GET /emergencies/hospital/inbox`, `PUT /emergencies/:id/respond`, `PUT /emergencies/:id/cancel`, … |
| Ambulances | `POST /ambulances`, `PUT /ambulances/:id/assign`, `/dispatch`, `/location`, `/status`; driver logins: `POST /ambulances/:id/driver`, `DELETE /ambulances/:id/driver` |
| Driver app | `GET /driver/assignment`, `PUT /driver/location`, `PUT /driver/status` |
| Hospital capacity | `PUT /hospitals/capacity` (`erBedsAvailable`, `icuBedsAvailable`, `acceptingEmergencies`) |
| Verification | admins: `GET /admin/hospitals?status=PENDING`, `PUT /admin/hospitals/:id/verification`; hospitals: `GET /hospitals/doctors`, `PUT /hospitals/doctors/:id/verification` |
| Notifications | `GET /notifications?unread=true`, `PUT /notifications/:id/read`, `PUT /notifications/read-all` |
| AI report reading | `PUT /patients/ai-consent`, `POST /reports/:id/analyze`, `PUT /reports/:id/lab-results/confirm`, `GET /reports/trends` |
| FHIR R4 export (ABDM/NRCeS profiles) | `GET /fhir/patients/me/bundle?type=prescriptions\|reports\|consultations\|wellness\|all&days=30`; doctors (consent-gated, logged): `GET /fhir/doctors/patients/:patientId/bundle?type=…` |
| ABHA (ABDM M1) | `GET /abdm/status`, `PUT /abdm/abha/manual`, `DELETE /abdm/abha`, `POST /abdm/abha/otp`, `POST /abdm/abha/verify`, `POST /abdm/abha/confirm`. See [docs/ABDM_INTEGRATION.md](docs/ABDM_INTEGRATION.md) |
| Wearable accounts (D18) | `GET /wearables/providers`, `POST /wearables/:provider/connect` (→ `{ url }`), `GET /wearables/:provider/callback` (browser redirect), `GET /wearables/connections`, `DELETE /wearables/connections/:id`; providers: `POST /wearables/webhooks/withings\|terra` (raw body, Terra signature-verified). Off until `WITHINGS_*` / `TERRA_*` and `PUBLIC_API_URL` are set (see `backend/.env.example`) |
| Vitals | `POST /vitals/batch`, `GET /vitals/summary?days=`, `GET /vitals/alerts`; doctors: `GET /doctors/vital-alerts`, `PUT /doctors/vital-alerts/:id/acknowledge`, `GET/PUT /doctors/patients/:id/vital-rules`, `GET /doctors/patients/:id/vitals/summary` |
| Medicines | `GET /medications` (schedules + today's doses), `POST /medications`, `PUT /medications/:id`, `DELETE /medications/:id`, `POST /medications/doses`, `GET /medications/adherence?days=30`; doctors (PRESCRIPTIONS consent): `GET /doctors/patients/:id/adherence` |
| Family / caregivers | `GET /caregivers`, `POST /caregivers/invitations`, `GET /caregivers/invitations`, `PUT /caregivers/invitations/:id/accept\|decline`, `PUT /caregivers/links/:id/revoke`, `GET /caregivers/people`, `GET /caregivers/people/:patientId[/vitals\|alerts\|medications\|appointments\|emergencies]`, `GET/POST /caregivers/dependants`, `PUT /caregivers/dependants/:patientId` |

### Medication reminders

Issuing a prescription creates a dose schedule per medicine by reading its frequency (`OD`, `BD`/`1-0-1`, `TDS`/`1-1-1`, `QID`, `HS`, `every 8 hours`; `SOS`/as needed gets no schedule) and duration (`5 days`, `2 weeks`, `1 month`). Anything unreadable gets a safe default (09:00, 30 days) and is flagged for the patient to check. A sweep every minute sends each due dose's reminder once (atomically, safe across instances) and marks doses not answered within 2 hours as missed. Adherence is the share of due doses (taken + skipped + missed) that were taken. Cancelling or completing a prescription stops its schedules.

### Family, caregivers and dependants

A patient invites a caregiver by email with named scopes (`VIEW_VITALS`, `VIEW_ALERTS`, `VIEW_MEDICATIONS`, `VIEW_APPOINTMENTS`, `RECEIVE_SOS`) and an optional expiry; the invitee accepts in Family. Every caregiver read is written to the patient's access log (`actorRole: "CAREGIVER"`). Caregivers are notified of vital alerts (`VIEW_ALERTS`), of SOS raised / accepted / completed / cancelled (`RECEIVE_SOS`), and once a day when 2+ doses are missed (`VIEW_MEDICATIONS`).

A guardian can add a **dependant** (an elderly parent or child without a phone): a Patient record with `managedBy` set, whose own User is inactive and cannot sign in. Notifications for a dependant go to the guardian, prefixed with the dependant's name. The guardian acts for them by sending `X-Acting-For: <dependant patientId>`; it is accepted only from the PATIENT who manages that dependant (anyone else gets 403) and is honoured **only** on these routes:

| Supports `X-Acting-For` | Always the signed-in user |
|---|---|
| `/api/patients/*` (profile, AI consent), `/api/appointments/*` (book, list, cancel), `/api/reports/*` (upload, list, files, analysis), `/api/prescriptions/*`, `/api/vitals/*`, `/api/medications/*`, `/api/emergencies/*` (raise, list, track, cancel), `/api/consents/*` | `/api/caregivers/*`, `/api/notifications/*`, `/api/auth/*`, and everything else |

An SOS raised for a dependant records `raisedBy` (the guardian), uses the guardian's device location, and the hospital console shows "Raised by <guardian> for <dependant>".

## Medical safety

AI output in Arogya Mitra is informational and supports clinicians; it never diagnoses or prescribes. Only verified doctors can prescribe. An SOS is never silently cancelled: if no hospital can take it, the patient is told to call **108 / 112** and the request stays open.

How an SOS is routed:
- It goes to the nearest verified hospital that is accepting emergencies. Cardiac, breathing and unconscious cases go to the nearest one with a free ICU bed, within the same radius step.
- If the hospital doesn't answer within `EMERGENCY_OFFER_TIMEOUT_SECONDS` (default 60), a sweep job passes the SOS to the next hospital. The radius widens from 10 to 25 to 50 km once nearer hospitals have been tried.
- When none is left, the patient is told to call 108 / 112 and their emergency contact gets an SMS. The sweep keeps checking for a hospital that comes back online.
- Ambulance ETAs are estimates: straight-line distance at an assumed 30 km/h. They are labelled as estimates everywhere they appear.
