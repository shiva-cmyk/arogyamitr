# Arogya Mitra

A connected healthcare platform that brings patients, doctors, hospitals and ambulance services together. It offers consent-based record sharing, appointment booking, AI-assisted report understanding and a safety-first SOS and ambulance workflow.

| Document | What it covers |
|---|---|
| [docs/AUDIT_AND_ROADMAP.md](docs/AUDIT_AND_ROADMAP.md) | Audit findings, product vision, phased roadmap |
| [docs/PROJECT_TRACKER.md](docs/PROJECT_TRACKER.md) | Status of every feature, with test evidence |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture and product decisions, and why |
| [docs/COMPETITIVE_ANALYSIS.md](docs/COMPETITIVE_ANALYSIS.md) | Market research and constraints |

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
  - Each hospital also joins `hospital:<hospitalId>`, which carries incoming SOS requests.
  - Joining `emergency:<id>` is authorised per emergency.
  - `consult:<appointmentId>` rooms carry WebRTC signalling for video consultations: only the appointment's patient and doctor, only for CONFIRMED VIDEO appointments, from 15 minutes before the slot until 60 minutes after it ends. Media is peer to peer (STUN, plus TURN when `TURN_URLS`/`TURN_SECRET` are set).
- **State changes are race-safe.** Every multi-step transition (SOS accept, ambulance assignment, appointment status, slot booking) is a conditional update guarded on the state it expects.

## Try it in 2 minutes (demo mode)

```bash
cd backend && npm install && npm run demo      # API on :5000, in-memory database with demo data
cd frontend && npm install && npm run dev      # web app on :5173
```

Sign in with any demo account; the password for all of them is `Demo@12345`.

| Account | What to try |
|---|---|
| `patient@demo.arogya` | My health (vitals, lab trends), book a doctor, upload a report, Privacy & sharing, SOS |
| `doctor@demo.arogya` | Video consultation with the demo patient (room open as soon as the demo starts), Today, a consented patient's record with vitals and trends, the vital alert worklist, write a prescription |
| `hospital@demo.arogya` | Emergency console (raise an SOS as the patient in another browser), ambulances, doctor verification |
| `admin@demo.arogya` | Hospital and doctor verification queues |

Demo data lives in memory and resets every time the demo restarts. It never touches your real database.

## Running locally

Prerequisites: Node 20+, Python 3.11, and a MongoDB 6+ connection string (for example, Atlas).

### Backend

```bash
cd backend
cp .env.example .env        # set MONGO_URI and a JWT_SECRET of 32+ characters
npm install
npm run dev                 # http://localhost:5000/api/health
```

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
cp .env.example .env        # set JWT_SECRET (32+ chars), AI_SERVICE_TOKEN, GEMINI_API_KEY
docker compose up --build   # web on :8080, API on :5000, MongoDB and AI service internal
```

The AI service isn't published to the host, and only the backend can call it (shared `AI_SERVICE_TOKEN`). Uploaded files and MongoDB data live in named volumes. CI (`.github/workflows/ci.yml`) runs every test suite, lints and builds the frontend, and builds the images.

## Tests

```bash
cd backend && npm test                                     # API + socket tests, in-memory MongoDB
cd ai-service && new_argoya_mitra/Scripts/python -m pytest
cd frontend && npm run lint && npm run build
```

The first backend run downloads a MongoDB 8 test binary (about 70 MB). Tests never touch your real database or `uploads/` folder.

## Key API surface

All endpoints are under `/api`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Directory (public) | `GET /doctors`, `GET /doctors/:id`, `GET /doctors/:id/slots?date=YYYY-MM-DD`, `GET /hospitals?lng=&lat=&radiusKm=&emergency=true`, `GET /hospitals/:id` |
| Appointments | `POST /appointments` (optional `shareRecords: true`, `mode: IN_PERSON \| VIDEO`), `GET /appointments/my`, `GET /appointments/doctor`, `PUT /appointments/:id/status` |
| Messages | `GET /appointments/:id/messages?before=&limit=`, `POST /appointments/:id/messages` (patient and doctor of the appointment; open from booking until 7 days after completion; 30/hour) |
| Video consultations | `GET /consultations/:appointmentId`, `GET /consultations/:appointmentId/ice-servers`, `POST .../consent` (patient), `POST .../identity`, `PUT .../notes`, `POST .../complete` (doctor). Signalling over Socket.IO: `consult:join`, `consult:signal`, `consult:leave` |
| Consent | `POST /consents`, `GET /consents`, `PUT /consents/:id/revoke`, `GET /consents/access-log`; doctors: `GET /doctors/patients`, `GET /doctors/patients/:patientId` |
| Reports | `POST /reports/upload` (multipart), `GET /reports/:id/file`, `GET /reports/my`, `DELETE /reports/:id` |
| Prescriptions | `POST /prescriptions`, `GET /prescriptions/my`, `PUT /prescriptions/:id/status` |
| Emergency | `POST /emergencies`, `GET /emergencies/hospital/inbox`, `PUT /emergencies/:id/respond`, `PUT /emergencies/:id/cancel`, … |
| Ambulances | `POST /ambulances`, `PUT /ambulances/:id/assign`, `/dispatch`, `/location`, `/status` |
| Verification | admins: `GET /admin/hospitals?status=PENDING`, `PUT /admin/hospitals/:id/verification`; hospitals: `GET /hospitals/doctors`, `PUT /hospitals/doctors/:id/verification` |
| Notifications | `GET /notifications?unread=true`, `PUT /notifications/:id/read`, `PUT /notifications/read-all` |
| AI report reading | `PUT /patients/ai-consent`, `POST /reports/:id/analyze`, `PUT /reports/:id/lab-results/confirm`, `GET /reports/trends` |
| Vitals | `POST /vitals/batch`, `GET /vitals/summary?days=`, `GET /vitals/alerts`; doctors: `GET /doctors/vital-alerts`, `PUT /doctors/vital-alerts/:id/acknowledge`, `GET/PUT /doctors/patients/:id/vital-rules`, `GET /doctors/patients/:id/vitals/summary` |

## Medical safety

AI output in Arogya Mitra is informational and supports clinicians; it never diagnoses or prescribes. Only verified doctors can prescribe. An SOS is never silently cancelled: if no hospital can take it, the patient is told to call **108 / 112** and the request stays open.
