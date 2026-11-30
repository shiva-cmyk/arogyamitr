# Security, privacy and operations

How Arogya Mitra protects health data, what to do when something goes wrong, and how long data is kept. It covers the controls in the code as of 5 Nov 2026. The legal points summarise the Digital Personal Data Protection Act, 2023 ("DPDP Act") and the DPDP Rules, 2025; have counsel confirm them before launch.

## 1. Threat model (summary)

**What we protect**
- **Health data:** profiles, allergies, history, reports and their files, lab values, vitals, prescriptions, consultation notes, SOS locations.
- **Identity data:** names, emails, phones, passwords, sessions.
- **The emergency workflow**, which must stay available.

| Threat | Main controls |
|---|---|
| Stolen or guessed passwords | bcrypt (12 rounds), password policy, per-IP rate limit, per-account lockout (5 failures / 15 min, same behaviour for unknown emails), reset via single-use emailed link |
| Token theft (XSS, extensions, malware reading storage) | Access token in memory only, 15-minute lifetime; refresh token in an `httpOnly` cookie scripts can't read; strict CSP on the web app |
| Refresh-token replay | Rotation on every use; reuse of a rotated token revokes the whole session ("family"); only SHA-256 hashes stored |
| CSRF against cookie endpoints | Cookie is `SameSite=Strict` and scoped to `Path=/api/auth`; `Origin` checked against `CLIENT_URL`; all other endpoints need a Bearer header |
| Lost or shared device | Sessions list with per-device sign-out, "sign out everywhere"; password change/reset revokes every session and bumps `tokenVersion` |
| Database dump or backup leak | Field-level AES-256-GCM encryption of the most sensitive fields (section 3); Atlas encryption at rest underneath |
| Over-broad doctor access | Consent grants with scopes and expiry, access log visible to the patient (D7) |
| Personal data in logs | Structured logger never logs bodies, tokens or query strings; people identified by `userId` only |
| Caching of health data | `Cache-Control: no-store` on every API response |
| Clickjacking, MIME sniffing, content injection | Helmet; API CSP `default-src 'none'; frame-ancestors 'none'`; web app CSP allows only its own scripts, the API and OSM tiles |
| Abuse of the reset endpoint | Always answers 200, separate rate limit (5 / 15 min / IP), token in the URL fragment so it never reaches servers or `Referer` |
| Denial of the SOS path | SOS creation is exempt from the general rate limit; health/metrics are outside it too |

**Out of scope today (tracked):** malware scanning of uploads, WAF/bot protection, MFA for doctors and hospitals, hardware-backed key management (KMS), signed download URLs for S3.

## 2. Sessions

| Item | Value |
|---|---|
| Access token | JWT (HS256), 15 min (`ACCESS_TOKEN_TTL`), claims `userId`, `role`, `sid` (session id), `tv` (token version), `jti` |
| Refresh token | `<sessionId>.<256-bit secret>`; server keeps only `sha256(secret)` |
| Idle lifetime | 30 days, renewed on each refresh (`REFRESH_TOKEN_TTL`) |
| Absolute lifetime | 90 days (`SESSION_MAX_AGE`) |
| Reuse grace | 10 s (`REFRESH_REUSE_GRACE`): a just-rotated token gets a new access token but no new refresh token, so two tabs refreshing at once don't sign the user out |

A guardian acting for a family member (`X-Acting-For`) is applied after the session check, so `req.user` is the dependant while `req.user.sid` stays the guardian's session. In the web app the "acting for" choice is tied to the session id, not the rotating access token.

Every authenticated request checks that the token's session is still live, so sign-out, revocation and password changes take effect at once (one indexed lookup per request). Sockets authenticate the same way at handshake, join `session:<sid>`, and are disconnected when the session is revoked.

**Web:** `POST /api/auth/login` sets the refresh cookie (`httpOnly`, `SameSite=Strict`, `Path=/api/auth`, `Secure` and `__Secure-` prefix in production) and returns the access token as `data.token`. The app keeps the access token in memory. It refreshes silently before expiry, and on a 401 it refreshes once and retries. On reload it restores the session from the cookie.

**Native apps:** send `X-Client: mobile`. Login and refresh then return `data.refreshToken` in the body and no cookie, and the app sends `{ refreshToken }` back in the body to `/api/auth/refresh` and `/api/auth/logout`. Store it in Keychain / Android Keystore, never in AsyncStorage.

| Endpoint | Purpose |
|---|---|
| `POST /api/auth/refresh` | Rotate the refresh token, get a new access token |
| `POST /api/auth/logout` | Revoke this device's session (works with an expired access token) |
| `POST /api/auth/logout-all` | Revoke every session |
| `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id` | List devices (device, created, last used), sign one out |
| `PUT /api/auth/password` | Change password (needs the current one); revokes all sessions and opens a new one for this device |
| `POST /api/auth/password-reset/request`, `/confirm` | Emailed reset link, single use, 30 minutes |

If the web app and API are ever on different *sites* (not just subdomains), set `REFRESH_COOKIE_SAMESITE=none` and serve both over HTTPS.

## 3. Encryption

**In transit:** TLS everywhere in production (terminate at the load balancer and set `TRUST_PROXY`). MongoDB Atlas connections use TLS.

**At rest:** Atlas storage encryption, plus field-level encryption in the API for:

| Collection | Fields |
|---|---|
| patients | `allergies[]`, `medicalHistory[].condition`, `medicalHistory[].notes`, `emergencyContact.phone` |
| reports | `analysis.extractedText` |
| prescriptions | `clinicalNotes` |
| appointments | `notes`, `doctorNotes` |
| consultations | `doctorNotes` |
| messages | `body` |
| wearableconnections | `accessToken`, `refreshToken` (also never selected unless asked for, never exported or logged) |

- **Format:** `enc:<keyId>:<iv>:<tag>:<ciphertext>` (AES-256-GCM, 96-bit random IV, base64url). Each value is bound to its field via GCM additional data, so ciphertext copied to another field won't decrypt.
- **Transparent:** Mongoose setters encrypt on save and on update queries, getters decrypt on read, and lean queries are decrypted in hooks. API responses are unchanged.
- **Don't query these fields.** Equality won't match (random IVs), and nothing in the code filters or sorts on them.
- **Startup:** production refuses to start without `FIELD_ENCRYPTION_KEY`. Development and tests use a throwaway key and log a loud warning. That data is unreadable after a restart, which is fine for the in-memory demo.
- **Decryption failure** (missing key, tampering) fails closed with a 500. Ciphertext is never returned.

### Key rotation

1. Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Store it in the secret manager, never in git.
2. Deploy with `FIELD_ENCRYPTION_KEY=<new>`, `FIELD_ENCRYPTION_KEY_ID=v2`, `FIELD_ENCRYPTION_OLD_KEYS=v1:<old>`. New writes use v2, and old values still read.
3. Run `npm run encrypt:backfill` (try `-- --dry-run` first). It re-encrypts every value not under the current key. It is idempotent, and it skips documents that change mid-run, so run it again until it reports 0 updates.
4. Remove `v1` from `FIELD_ENCRYPTION_OLD_KEYS` and redeploy.
5. Rotate on a schedule (yearly) and immediately if a key may have leaked.

The same command encrypts legacy plaintext the first time encryption is enabled on an existing database.

**`JWT_SECRET` rotation:** changing it signs everyone's access tokens out within 15 minutes. Refresh tokens are unaffected (they are random, not JWTs), so users don't notice.

## 4. Privacy (DPDP Act 2023)

| Obligation | How it's met |
|---|---|
| Notice (s.5) | Plain-language notice at `/privacy-notice`, linked from registration and every page footer. Registration records `consentToTermsAt` and `privacyNoticeVersion`; set `REQUIRE_NOTICE_ACCEPTANCE=true` (the production default) to make acceptance mandatory |
| Specific, revocable consent (s.6) | Scoped, expiring access grants (D7); separate AI-processing consent (D5) |
| Right to access (s.11) | `GET /api/privacy/export`: account, profile, appointments, prescriptions, reports metadata and readings, vitals, alerts, grants, access log, SOS history, notifications, sessions and privacy requests, as JSON |
| Right to erasure (s.12) | `POST /api/privacy/erasure-request`, 7-day cooling-off (`ERASURE_COOLING_OFF_DAYS`), cancellable (`PUT /api/privacy/requests/:id/cancel`), executed by an hourly job |
| Security safeguards (s.8(5)) | This document |
| Breach notification (s.8(6)) | Section 6 |
| Grievance redressal (s.13) | Grievance contact in the notice; respond within 30 days |

**What erasure does:**
- Deletes uploaded files from storage, reports (and legacy medical reports), vitals, vital alerts and rules, access grants, notifications, sessions and reset tokens.
- Anonymises the account: the name becomes "Deleted user", the email a non-routable placeholder, the phone is removed, the password is randomised, and the account is marked inactive with `deletedAt`.
- Strips the patient profile to an empty stub, so retained records keep a valid reference.
- Removes the patient's own free text from appointments, coarsens SOS locations to about 1 km, and drops the free-text reason from the request record.
- Sends the confirmation email to the original address before it is removed.

## 5. Retention

| Data | Kept for | Why |
|---|---|---|
| Account, profile, reports, files, vitals, notifications | Until the account is erased | Service delivery; the person controls it |
| Consultation records (appointments with doctor notes) and prescriptions | Retained after erasure, de-identified; delete after **3 years** from the last consultation (daily purge job `jobs/retentionPurge.js`) | Indian Medical Council (Professional Conduct) Regulations 2002, reg. 1.3.1: doctors keep patient records for 3 years. DPDP s.8(7) allows retention required by law |
| SOS records | As consultation records, location coarsened, description removed | Medico-legal record of the emergency response |
| Video consultation records and consultation messages | As consultation records, attributed to the anonymised account | Part of the clinical record (Telemedicine Practice Guidelines 2020 require records of teleconsultations) |
| Medication schedules and dose logs | As consultation records; schedules switched off, the patient's dose notes removed | Clinical record of treatment adherence |
| Caregiver links and invitations, ABHA link sessions, the ABHA number on the profile | Deleted on erasure | Access relationships and identifiers, no clinical value |
| Registered phones (push tokens) | Deleted on erasure; tokens never exported | Device credentials |
| Linked wearable accounts (Withings, Terra) | Until disconnected; on disconnect or erasure access is revoked at the provider where possible and the encrypted tokens deleted. Exported without tokens. Unfinished connections are deleted after 24 h, OAuth states after 10 min | Access credentials, no clinical value; imported readings are vitals |
| Managed family profiles | Erasure is refused while the account manages any; profiles added during the cooling-off period are erased with the account | Only reachable through the guardian |
| Access log (who viewed a record) | **1 year** (daily purge job `jobs/retentionPurge.js`) | DPDP Rules 2025: logs kept for at least one year for security and breach investigation |
| Sessions | 30 days after their absolute expiry (TTL index); deleted on erasure | Detect reuse of expired sessions |
| Login throttle records | 24 h after the last failure (TTL index) | Lockout |
| Password reset tokens | 24 h after expiry (TTL index) | Single use |
| Privacy requests | Kept (no personal data after erasure) | Evidence the request was honoured |
| Application logs | 90 days in the log platform (configure there) | Operations and security; contain user ids only |
| Backups | 35 days rolling (Atlas) | Restored backups must re-run completed erasures before use |

## 6. Incident and breach response runbook

**Severity**
- **SEV1:** confirmed or likely exposure of personal data, or the SOS path down.
- **SEV2:** a security control failing without known exposure.
- **SEV3:** everything else.

The first responder declares the severity. Anyone can declare a SEV1.

**First hour (contain)**
1. Open an incident channel and a timeline doc. Record every action with UTC and IST times.
2. Contain the incident:
   - Leaked credentials or tokens: rotate `JWT_SECRET`, run `logout-all` for affected users (or bump everyone's `tokenVersion`), and rotate `AI_SERVICE_TOKEN` and `METRICS_TOKEN`.
   - Leaked encryption key: rotate it (section 3) and treat the encrypted fields as exposed.
   - Database exposure: restrict network access in Atlas and rotate the DB credentials.
   - Compromised dependency: pin it or roll back.
3. Preserve evidence: log exports (filter by `requestId`, `userId`, `event`), Atlas audit logs, and the `Session` documents with `revokedReason: REUSE_DETECTED`. Don't wipe affected systems.

**Within 24 hours (assess)**
- Work out what data was affected (which fields, encrypted or not), whose, how many people, and since when.
- Decide whether it is a *personal data breach*, meaning any unauthorised processing, disclosure, loss of access or alteration.

**Notify (DPDP Rules 2025, rule 7)**
1. **Without delay**, tell the **Data Protection Board of India** with a brief description: nature, extent, timing, location and likely impact.
2. **Within 72 hours** of becoming aware (or longer if the Board allows), send the Board a detailed report covering:
   - facts and circumstances, and the cause;
   - mitigation taken;
   - the person responsible, if known;
   - remedial measures to prevent recurrence;
   - a report on the notifications sent to affected people.
3. **Without delay**, tell each **affected person** in plain language through the app and email:
   - what happened and when;
   - the likely consequences for them;
   - what we have done;
   - what they should do (for example, reset their password or watch for phishing);
   - who to contact (the grievance officer).
4. Also tell CERT-In **within 6 hours** for reportable cyber incidents (CERT-In Directions, 28 Apr 2022).
5. Tell partner hospitals whose patients are affected.

**After (learn)**
- Within 10 working days, hold a blameless post-mortem with timeline, root cause, what worked, and action items with owners.
- Add regression tests and update this document.

**Useful signals:**
- `event` values in logs: `auth.lockout`, `auth.refresh_reuse`, `auth.password_reset`, `privacy.erasure_*`, `privacy.export`.
- Metrics: `http_requests_total{status="401"|"429"}` spikes, 5xx rate, `emergencies_open`.

## 7. Observability

- **Logs:** one JSON line per request on stdout with `requestId`, `method`, `path` (no query string), `route`, `status`, `latencyMs` and `userId`. Errors add a stack. `LOG_LEVEL`, `LOG_FORMAT=json|pretty`. Bodies, headers, tokens and medical data are never logged.
- **Request ids:** `X-Request-Id` is accepted when safe (`[A-Za-z0-9._:-]{1,64}`), otherwise generated. It is returned on every response; quote it in support tickets.
- **Health:**
  - `GET /api/health` is liveness.
  - `GET /api/health/ready` is readiness. It returns 503 only if MongoDB is down; an unreachable AI service reports `degraded` with 200.
- **Metrics:** `GET /api/metrics` in Prometheus text format, with `Authorization: Bearer $METRICS_TOKEN` (the endpoint is disabled when the token is unset). It exposes:
  - `http_requests_total{method,route,status}`;
  - the `http_request_duration_seconds` histogram;
  - `socket_connections_active`, `emergencies_open`, `mongodb_connected`;
  - process memory and uptime.
  Route labels are templates (`/api/reports/:id`), and unknown paths collapse into `unmatched`.
- **Shutdown:** on SIGTERM the API stops schedulers, closes sockets, drains HTTP and disconnects MongoDB. It is forced after `SHUTDOWN_TIMEOUT_MS` (10 s).

**Suggested alerts:**
- 5xx rate above 1% for 5 min;
- p95 latency above 1 s;
- readiness failing;
- `emergencies_open` with a `REQUESTED` emergency older than 2 min (needs a query alert);
- any `auth.refresh_reuse` event.

## 8. Headers

- **API:**
  - Helmet: HSTS, `nosniff`, `Referrer-Policy: no-referrer`, CORP `same-site`;
  - CSP `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;
  - `Permissions-Policy` disabling camera, microphone, geolocation and payment;
  - `Cache-Control: no-store` on `/api/*`;
  - `X-Powered-By` removed.
- **Web app (nginx):**
  - CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.tile.openstreetmap.org; connect-src 'self' ${API_ORIGIN} ${API_WS_ORIGIN}; object-src 'none'; frame-ancestors 'none'`. `API_ORIGIN` is set at container start (default: the build's `VITE_API_URL`), and the `ws(s)://` form is derived from it.
  - Also `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (geolocation for the SOS page only) and `COOP`.
