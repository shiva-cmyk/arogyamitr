# ABDM Integration: Status and Roadmap

_Last updated 5 Nov 2026. Covers ABDM (Ayushman Bharat Digital Mission) milestones M1 (ABHA), M2 (Health Information Provider, HIP) and M3 (Health Information User, HIU)._

Items marked **[UNVERIFIED]** could not be checked against an official ABDM or NRCeS source from our tooling. Re-check each one in the ABDM sandbox (Swagger and Postman collections) before certification.

## 1. What is built

### 1.1 FHIR R4 export (groundwork for M2)

Code: `backend/src/modules/fhir/`.

- **Mappers** (`fhir.mappers.js`) are pure functions with no database access. They build NRCeS document Bundles:
  - Each Bundle has `type: document`, an `identifier` and a `timestamp`.
  - `meta.profile` is set to `…/StructureDefinition/DocumentBundle`.
  - The Composition is the first entry.

  | Record | Built from | Main resources |
  |---|---|---|
  | `PrescriptionRecord` | Each prescription | Composition (SNOMED 440545006), Patient, Practitioner, Organization, Condition (diagnosis), one MedicationRequest per medicine. Each MedicationRequest has dosage text, plus timing, dose and duration parsed where possible. |
  | `DiagnosticReportRecord` | Reports of type BLOOD_TEST, URINE_TEST, X_RAY, MRI, CT_SCAN, ULTRASOUND, ECG or OTHER | Composition (SNOMED 721981007), DiagnosticReportLab, a LOINC-coded Observation per lab value, DocumentReference for the file. See below. |
  | `OPConsultRecord` | Each COMPLETED appointment | Composition (SNOMED 371530004), Encounter (AMB, finished). Sections: chief complaint (422843007, as a Condition); medications (721912009, if the visit has a prescription); and the doctor's notes as narrative. |
  | `WellnessRecord` | Vitals in a window (default 30 days, `days` up to 365, at most 2000 readings) | Observations grouped into the IG's titled sections (Vital Signs, Body Measurement, Physical Activity, Other Observations). Blood pressure is the 85354-9 panel with 8480-6/8462-4 components. The source device is noted, and wearables are labelled "not clinical-grade". |

  Details for `DiagnosticReportRecord`:
  - Each Observation has a UCUM `valueQuantity`, a `referenceRange` and an H/L/N interpretation.
  - Values are exported only when they were found in the document text.
  - Values the patient hasn't confirmed get `preliminary` status and a note.
  - The DocumentReference carries the file's metadata (type, size, name). The file itself is not embedded yet.

- **Resource ids** come from `HMAC-SHA256(FHIR_ID_SECRET, key)`, formatted as a UUID (`fhir.ids.js`).
  - They are stable, so re-exports update records instead of duplicating them.
  - They are not reversible: database ids never appear in the output.
  - Prescriptions and OP consults share MedicationRequest ids.
- **Identifiers**:
  - Patient: our pseudonymous id. The ABHA number is added only when it is **verified**.
  - Practitioner: HPR id (`https://doctor.ndhm.gov.in`) and the medical council registration number.
  - Organization: HFR id (`https://facility.ndhm.gov.in`) and the state registration number.
- **Endpoints** return `application/fhir+json` with `Cache-Control: no-store`. The response is a `collection` Bundle holding one document Bundle per record, the same unit ABDM uses for a care context.
  - `GET /api/fhir/patients/me/bundle?type=prescriptions|reports|consultations|wellness|all&days=30`: for the patient.
  - `GET /api/fhir/doctors/patients/:patientId/bundle?type=…`: for doctors.
    - It includes only the record types the doctor's active grant covers (PRESCRIPTIONS, REPORTS, APPOINTMENTS, VITALS).
    - Demographics are included only with the PROFILE scope.
    - Each scope is checked and logged through `authorizeDoctorAccess` with action `EXPORT_FHIR`, so it shows in the patient's access history.
- **Self-check**: `fhir.validate.js` checks the structure of each Bundle:
  - required Composition elements,
  - every reference resolves inside the Bundle,
  - NRCeS profiles are present,
  - no database ids leak.

  It is **not** a substitute for the official validator (see §4).
- **UI**:
  - Patients: Privacy & sharing → "Download my records (FHIR)".
  - Doctors: patient record → "Export FHIR".

### 1.2 ABHA linking (M1, verification only)

Code: `backend/src/services/abdm/` (gateway adapter) and `backend/src/modules/abdm/` (patient endpoints). UI: Profile → "ABHA (Health ID)".

- `Patient.abha` holds `{ number (XX-XXXX-XXXX-XXXX), address (name@abdm / name@sbx), verified, verifiedAt, linkedVia }`.
  - The server owns this field; it cannot be set through `PUT /patients/profile`.
  - A verified ABHA number is unique across patients (partial unique index).
- **Configuration**: set `ABDM_ENV=sandbox|production`, `ABDM_CLIENT_ID` and `ABDM_CLIENT_SECRET`. Optional overrides: `ABDM_BASE_URL`, `ABDM_GATEWAY_URL`, `ABDM_ABHA_URL`, `ABDM_CM_ID`, `ABDM_CERT_PATH`, `ABDM_TIMEOUT_MS`, `ABDM_OTP_RATE_LIMIT`.
  - Without the three required variables, the OTP endpoints return **503 "ABDM integration not configured"**.
  - In that case the UI shows "OTP verification coming soon" and offers manual entry.
- **Gateway adapter**:
  - A session token from `POST {gateway}/api/hiecm/gateway/v3/sessions` (`clientId`, `clientSecret`, `grantType: client_credentials`), with `REQUEST-ID`, `TIMESTAMP` and `X-CM-ID` headers.
  - The token is cached until 60 s before `expiresIn`. Concurrent requests share one fetch, and the token is refetched once on a 401.
  - ABDM's public key is fetched and cached for 6 h.
  - Identifiers and OTPs are encrypted with **RSA/ECB/OAEPWithSHA-1AndMGF1Padding** and base64-encoded.
- **Flow**:
  1. `POST /api/abdm/abha/otp` `{ loginHint: abha-number|abha-address, otpSystem: aadhaar|abdm, value }`
     - Calls ABHA v3 login "request OTP" with scope `[abha-login|abha-address-login, aadhaar-verify|mobile-verify]`.
     - Returns an opaque `sessionId`. ABDM's `txnId` stays on the server.
     - Limited to 5 requests per patient per 15 minutes.
  2. `POST /api/abdm/abha/verify` `{ sessionId, otp }`
     - Verifies the OTP and uses the returned X-token once to fetch the ABHA profile. The token is never stored.
     - Checks that ABDM returned the ABHA that was asked for.
     - Compares name (lenient), date of birth (on whatever parts ABDM gives) and gender with our profile.
     - After 3 wrong OTPs the attempt is locked. Sessions expire after 10 minutes.
  3. `POST /api/abdm/abha/confirm` `{ sessionId, confirm: true, acceptNameMismatch? }`
     - Links the ABHA only after the patient confirms.
     - A DOB or gender mismatch **blocks** linking. A name mismatch needs explicit acknowledgement.
     - Sets `verified: true` and `linkedVia: ABDM_OTP_AADHAAR|ABDM_OTP_MOBILE`.
- **Manual entry**: `PUT /api/abdm/abha/manual` stores `verified: false, linkedVia: MANUAL`.
  - The entry is shown as "Unverified" and is never exported or shared as an identifier.
  - It cannot overwrite a verified ABHA; unlink first with `DELETE /api/abdm/abha`.
- **Logging**: ABHA numbers, addresses, OTPs, tokens and ABDM response bodies are never logged. Failures log only the HTTP status and ABDM's error code.

### 1.3 Registry identifiers

- `Hospital.hfrId`: Health Facility Registry, format `IN` + 10 digits **[UNVERIFIED format]**.
- `Doctor.hprId`: Healthcare Professionals Registry, 14 digits formatted `XX-XXXX-XXXX-XXXX`.

Both are optional, validated, normalised, editable on the hospital and doctor profile pages, and used as FHIR identifiers. They are self-declared: nothing checks them against HFR or HPR yet.

### 1.4 Tests

- `tests/fhir.mappers.test.js`: each record type, codes, units, references, ids and leak checks.
- `tests/fhir.api.test.js`: endpoints, consent gating and logging, HPR/HFR validation.
- `tests/abdm.test.js`, using a fake ABDM server (`tests/helpers/fakeAbdm.js`) that decrypts with its own RSA key:
  - formats and matching,
  - the not-configured path and manual entry,
  - token caching, expiry and refresh,
  - the OTP request/verify/confirm flow,
  - mismatches, lockout, duplicates and outages.

## 2. Mapping our consent scopes to ABDM HI types

ABDM consent artefacts list `hiTypes`. They correspond to our `AccessGrant.scopes` (DECISIONS D7) as follows:

| Our scope | ABDM HI type(s) | FHIR record we produce |
|---|---|---|
| `PRESCRIPTIONS` | `Prescription` | PrescriptionRecord |
| `REPORTS` | `DiagnosticReport` (and `HealthDocumentRecord` for other uploads, not built yet) | DiagnosticReportRecord |
| `APPOINTMENTS` | `OPConsultation` | OPConsultRecord |
| `VITALS` | `WellnessRecord` | WellnessRecord |
| `PROFILE` | none (demographics travel inside every record) | Patient resource detail |
| none | `DischargeSummary`, `ImmunizationRecord` | Not built |

Other mappings:
- ABDM consent `permission.dateRange` and `dataEraseAt` map to our record date filters and `AccessGrant.expiresAt`.
- `purpose.code` maps to `AccessGrant.purpose`. ABDM uses coded purposes such as CAREMGT and BTG; a code field would need to be added.

## 3. Steps to certification

Vendors report 6–9 months for M1–M3 (COMPETITIVE_ANALYSIS §3).

### 3.1 Prerequisites (owner)

1. **Sandbox access.** Register at the ABDM sandbox portal to get `client_id` and `client_secret`, and ask NHA to enable **V3 APIs** for the client id. A client without V3 access gets "Resource forbidden" (ABDM developer forum).
2. **HFR.** Register each facility in the Health Facility Registry and record the HFR id in the hospital profile.
3. **HPR.** Doctors register in the Healthcare Professionals Registry and enter their HPR id.
4. **Public HTTPS URL** for the backend, with a valid TLS certificate, reachable by the ABDM gateway. This is needed for callbacks (M2/M3).
5. **Legal.** Privacy policy and terms that name ABDM data flows (also needed for DPDP).

### 3.2 M1: ABHA

Done:
- ABHA verification and login by OTP (number or address, Aadhaar or mobile OTP),
- profile fetch, demographic match with patient confirmation,
- storage of the verified ABHA.

Still to do for M1 certification:
- Run the flow against the real sandbox and fix any field or path differences. All paths and scopes are in `services/abdm/abha.js` (`FLOWS`) and `gatewayClient.js`. **[UNVERIFIED]**:
  - the `/abha/api/v3/profile/public/certificate` path (older docs use `healthidsbx.abdm.gov.in/api/v1/auth/cert`),
  - the ABHA-address login paths under `/v3/phr/web/login/...`,
  - production hosts `live.abdm.gov.in` and `abha.abdm.gov.in`.
- **ABHA creation** (enrolment by Aadhaar OTP: `/v3/enrollment/request/otp`, `/v3/enrollment/enrol/byAadhaar`, `/v3/enrollment/auth/byAbdm`), if we want to create ABHAs as well as link them. NHA's M1 checklist usually expects creation too.
- Showing and downloading the **ABHA card** (`/v3/profile/account/abha-card`) **[UNVERIFIED]**.
- Scan & Share (facility QR, HFR-linked) for OPD registration.
- UI and copy reviewed against the NHA M1 test cases; record a demo video for NHA.

### 3.3 M2: HIP (share records)

1. **Bridge registration.** Register our bridge (callback) URL and service, and map the HFR facility ids to it via the gateway bridge APIs.
2. **Care contexts.** Each prescription, report, completed appointment and wellness window becomes a care context. Our stable FHIR document ids are ready to serve as care-context references.
   - **HIP-initiated linking**: after a visit, call the gateway's link-care-context API with the patient's verified ABHA address/number and a link token.
   - **User-initiated discovery and linking**: implement the callbacks
     - `/v3/hip/patient/care-context/discover` (match on ABHA and demographics),
     - `/v3/hip/link/care-context/init` (send the patient an OTP),
     - `/v3/hip/link/care-context/confirm`.
   - Exact v3 callback paths are **[UNVERIFIED]**; take them from the sandbox Swagger.
3. **Consent notification.** Receive `consent/hip/notify`, store the consent artefact (id, HI types, date range, expiry, signature) and acknowledge it.
4. **Health information request.** Receive `health-information/hip/request`, then:
   - check it against a stored, unexpired artefact,
   - build the FHIR bundles with the existing mappers, filtered by HI type and date range,
   - encrypt them with **Fidelius** (ECDH on Curve25519 with the HIU's `keyMaterial` and nonce, then AES-GCM),
   - push them to the HIU's `dataPushUrl`,
   - send `health-information/notify` with the delivery status.
5. **Attachments.** DocumentReference attachments must carry the file inline (`attachment.data`, base64) in the pushed data. Add an inline mode to `buildDiagnosticReportRecord`, reading from `storage`. The API currently returns metadata only.
6. **Audit.** Write an AccessLog entry for every ABDM pull, with action `ABDM_SHARE`, the consent id and the HIU id.

### 3.4 M3: HIU (fetch records)

1. Send a consent request to the patient's ABHA address with purpose, HI types, date range and expiry.
2. Receive `consents/hiu/notify`, then fetch the artefact.
3. Request health information:
   - generate an ephemeral Curve25519 key pair and nonce,
   - receive the pushed, encrypted bundles at our data-push URL,
   - decrypt them with Fidelius,
   - verify each bundle with the FHIR validator,
   - store the bundles as reports or records, marked by source.
4. In the UI: a patient-facing consent request list, "fetch my records from other hospitals", and display of imported records.

### 3.5 Owner checklist

- [ ] ABDM sandbox account, `ABDM_CLIENT_ID` / `ABDM_CLIENT_SECRET`, with V3 API access enabled.
- [ ] Set `ABDM_ENV=sandbox` and the credentials in the deployed environment, never in the repo.
- [ ] Set `FHIR_ID_SECRET` once per deployment and never change it.
- [ ] HFR registration for each facility; HPR registration for each doctor.
- [ ] Public HTTPS base URL for callbacks; register it as the bridge URL.
- [ ] Run the M1 flow in the sandbox and update any differing paths or fields in `services/abdm/`.
- [ ] Confirm the HFR id format and the `[UNVERIFIED]` LOINC codes (`fhir.codes.js`, `verified: false`).
- [ ] Validate exported bundles with the official HL7 validator and the NRCeS package (§4) and fix any errors.
- [ ] Build the M2 callbacks, Fidelius and inline attachments (§3.3), then apply for M2 functional testing.
- [ ] Build M3 (§3.4) and apply for M3 testing.
- [ ] NHA security audit (CERT-In empanelled auditor) before production. Production credentials and hosts come from NHA after this.

## 4. Validating exports with official tooling

**Not done yet.** On 5 Nov 2026 we checked the demo patient's export (5 documents: 1 prescription, 2 lab reports, 1 consultation, 1 wellness record with 121 observations) only with our structural self-check, which found 0 errors. We did not run the official HL7 validator, which needs a ~180 MB download, the NRCeS package and terminology-server access.

To run it:

```bash
# HL7 validator from https://github.com/hapifhir/org.hl7.fhir.core/releases
java -jar validator_cli.jar bundle.json -version 4.0.1 -ig ndhm.in#6.5.0
```

The export is a `collection`; validate each document Bundle in `entry[].resource` on its own.

## 5. Sources

- [NRCeS FHIR IG for ABDM v6.5.0](https://nrces.in/ndhm/fhir/r4/): profiles list, PrescriptionRecord, DiagnosticReportRecord, OPConsultRecord and WellnessRecord StructureDefinitions, WellnessRecord example 01, DiagnosticReport-Lab example 03 (identifier systems and the Composition type 721981007).
- ABDM v3 gateway session path and `X-CM-ID` values: community ABDM integration docs and [ABDM developer forum](https://devforum.abdm.gov.in/) threads (V3 access, invalid credentials).
- ABHA v3 login request/verify shapes and scopes: [ABDM developer forum](https://devforum.abdm.gov.in/t/login-using-abha-number-in-v3-m1/8347) and the PSMRI FHIR-API documentation on DeepWiki (third party).
- RSA OAEP-SHA-1 encryption for V3: [community ABDM docs, Encoding & RSA Encryption](https://kiranma72.github.io/abdm-docs/1-basics/encoding-rsa-encryption) and an ABDM developer forum thread.
- LOINC: 1521-4 confirmed via [findacode](https://www.findacode.com/loinc/1521-4--glucose-2h-p-meal-serpl-mcnc.html), 93832-4 via [AutoICD](https://autoicdapi.com/loinc/93832-4). Other codes were not confirmed online (loinc.org could not be reached); see `fhir.codes.js`.
- FHIR R4 core: Bundle/document rules, vital-signs profile codes.
