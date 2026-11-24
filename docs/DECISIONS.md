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
- A migration copies the old module's records into `Report`. It runs automatically at server start, is safe to repeat, and leaves the old collection untouched. It can also be run by hand with `npm run migrate:medical-reports`.
- **Retired on 24 Nov 2026 with the owner's approval.** The old endpoint's code is removed, and `/api/medical-reports` now answers **410 Gone** pointing to `/api/reports`. The legacy data model stays only for the migration and for erasing old records on request.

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

## D10. SOS escalation runs as a database sweep, not in-process timers

**Decision:**
- An unanswered SOS offer moves to the next hospital after `EMERGENCY_OFFER_TIMEOUT_SECONDS` (default 60).
- The search widens 10 → 25 → 50 km once nearer hospitals are used up.
- CARDIAC, BREATHING and UNCONSCIOUS cases prefer the nearest hospital with a free ICU bed, but never one in a farther radius step.
- A timeout is recorded separately from a rejection. A late accept still wins if the sweep hasn't moved the SOS yet.

**Why:**
- A sweep survives restarts and works across several servers.
- Each move is a single write guarded on the exact offer it replaces, so two moves can't both win.
- The cost is up to about 10 seconds of extra delay per hop.

## D11. Ambulance drivers are created by their hospital, one login per ambulance

**Decision:**
- Drivers can't self-register.
- A driver's access comes only from `ambulance.driverUserId`, so unlinking revokes it immediately.
- The hospital dispatches. The driver moves the trip from Arriving through to Complete and shares GPS.

**Why:** it keeps the same strict trip steps and clear accountability, with no open sign-up for drivers.

## D12. SMS goes through one adapter; ETA is a labelled straight-line estimate

**Decision:**
- **SMS:**
  - Providers: `console` (default), `msg91` (needs a DLT-approved template) or `twilio`.
  - Sending is fire-and-forget, so a slow provider never delays an SOS.
  - Messages to emergency contacts contain no medical details.
- **ETA:** straight-line distance at 30 km/h, minimum 1 minute, always labelled as an estimate.

**What would change it:** a routing API key (Google, Mapbox or OSRM) for road-based ETAs.

## D13. Medicines: schedules come from prescriptions; adherence counts only due doses

**Decision:**
- **Schedules:** issuing a prescription creates dose schedules by parsing its frequency and duration. Anything that can't be read gets a safe default and a "please check" flag.
- **Due doses:** a dose counts once it is taken or skipped, or once its 2-hour grace window has passed. Doses not seen within 24 hours, for example during an outage, are never back-filled as missed.
- **Reminders:** sent once each, claimed atomically, so this is safe on several servers.

## D14. Caregivers and dependants

**Decision:**
- **Caregivers** follow the same rules as doctor consent (D7):
  - access to named scopes, with an optional expiry;
  - revocable by either side;
  - every read logged in the patient's access log.
  Invitations are addressed to an email, so inviting never reveals whether an account exists.
- **Dependants** (an elderly parent, a child):
  - each is a patient record managed by a guardian, with an inactive user account that can't sign in;
  - the guardian acts for them through an `X-Acting-For` header, which is accepted only on a named list of patient routes and checked in one middleware;
  - the dependant's notifications go to the guardian.

## D15. Video consultations are peer-to-peer and never recorded

**Decision:**
- **Media:** WebRTC goes directly between doctor and patient, with signalling over the existing authenticated sockets. Only timings and checkpoints are stored, never audio or video.
- **Relay:** a TURN server is optional and configured by env; credentials are time-limited HMAC.
- **Telemedicine Practice Guidelines** are enforced on the server for video appointments:
  - the patient must consent before joining;
  - the doctor confirms the patient's identity before completing;
  - List A needs a consultation that actually happened (both sides present);
  - List B also needs it to be a follow-up;
  - prohibited drugs are always refused.
- **Messaging:** per appointment, no edit or delete, open until 7 days after completion, rate-limited, and notification text never includes the message.

## D16. Mobile app: Expo with Health Connect and HealthKit; steps sync for completed days only

**Decision:**
- **Libraries:** `react-native-health-connect` on Android and `@kingstinct/react-native-healthkit` on iOS (actively maintained, typed, has its own config plugin).
- **Sync data:**
  - only after the patient connects a health app;
  - readings are de-duplicated by platform record id;
  - steps are sent as one total per completed local day, so a mid-day total is never stored;
  - HRV is SDNN on iOS and RMSSD on Android, both stored as `HRV`.
- **Background sync** runs about every 15 minutes, within platform limits.
- **Urgent push:** iOS urgent alerts use `time-sensitive`, because true critical alerts need an Apple entitlement.

## D17. English, Hindi and Telugu everywhere, chosen per user

**Decision:**
- **Libraries:** i18next + react-i18next on web (browser language detector) and mobile (expo-localization). One JSON file per namespace per language; on the web English is bundled and Hindi/Telugu load on demand.
- **Preference:** `User.preferredLanguage` (`en`|`hi`|`te`, default `en`), set by `PUT /api/auth/preferences` (any role) or at registration, returned by login, refresh and `/auth/me`. After sign-in the account's language is applied, unless the user picked one on the sign-in page in that tab; that choice is then saved to the account.
- **Server texts** (notifications, push, SMS) are rendered in the recipient's language when sent and stored already translated. A dependant's go out in the guardian's language; SMS to a non-user emergency contact uses the patient's. Free text (names, medicines, notes, reasons) is never translated. Emails stay English for now.
- **Data stays language-neutral:** enum values, `VitalAlert.message`, SOS cancel reasons and prescription suggestions are stored in English; clients translate at display time (vital alerts from `type` + `reading`).
- **AI report explanations** are generated in the patient's language: the unchanged English safety prompt plus a language block. Lab names, units and codes stay English; the summary and notices are templated per language.
- **Formatting:** Intl with `en-IN` / `hi-IN` / `te-IN`, Latin digits and Indian grouping, in the browser's time zone (server texts use India time).
- **Quality gates:** locale parity (web script, mobile Jest), a used-key check, and a raw-JSX-text lint rule (web) / parser test (mobile).

**Why:**
- Many patients in the launch region read Hindi or Telugu more easily than English, and safety texts (SOS, 108/112, critical alerts, consent) must be understood the first time.
- Language-neutral records stay readable by every clinician and pharmacist whatever their UI language.

**Open:** every Hindi/Telugu string needs review by native-speaking clinicians before launch (`frontend/src/locales/README.md` lists the safety-critical keys). Hindi/Telugu SMS are Unicode (70 characters per segment) and need per-language DLT templates with MSG91. AI explanations have no post-generation safety filter in any language.

## D19. Visual identity "peacock and marigold", with light and dark themes

**Decision:**
- **Identity:** a deep peacock teal (trust, care) with a marigold accent (warmth), on warm ivory in light mode and indigo night in dark mode. The signature motif is the pulse line: it is the logo, and it draws itself across hero panels. Headings use the Outfit typeface, bundled with the app (no font CDN); Hindi and Telugu fall back to the device's Indic fonts.
- **Themes:** every colour is a design token in `frontend/src/index.css`. Dark mode is a second set of token values under `:root[data-theme="dark"]`, so no component has theme-specific code. The choice is light, dark or "follow my device", saved in the browser.
- **No flash, CSP-safe:** `public/theme-init.js` applies the saved theme before first paint. It is a separate same-origin file because the production Content-Security-Policy forbids inline scripts.
- **Theme switch animation:** where the browser supports the View Transitions API, the new theme spreads out in a circle from the button that was pressed. Elsewhere, and for people who prefer reduced motion, it switches instantly.
- **Quick search (Ctrl+K):** a keyboard palette to jump to any page or run common actions (theme, language, SOS, sign out).
- **Motion:** short, purposeful animations (page ease-in, button press, modal pop, SOS pulse ring), all disabled under `prefers-reduced-motion`.

**Why:**
- Most health apps look alike (clinical blue on white). A warm, recognisably Indian palette and one consistent motif make the product memorable without hurting readability.
- Tokens keep both themes consistent and make future re-branding a one-file change.
- Chart colours and status colours keep their validated values in both themes.

**What would change it:** user research showing the palette reduces trust or legibility for older patients; then adjust token values only.
