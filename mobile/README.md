# Arogya Mitra patient app (Expo / React Native)

The patient companion app. It exists because a website cannot read **Google Health Connect** (Android) or **Apple HealthKit** (iOS) (see `docs/DECISIONS.md`, D1). The app does two things the web app can't:

1. It syncs smartwatch and home-device vitals to the backend in the background.
2. It gives a fast, native SOS with one-tap 108 / 112 calling.

Expo SDK 58 (React Native 0.88, React 19.3), JavaScript, Expo Router. Node **22.13+** is required by SDK 58 (`.nvmrc`). Node 20 still bundles and runs the tests, but the CLI warns.

## Features

| Screen | What it does |
|---|---|
| Sign in | Email and password. Only `PATIENT` accounts are allowed. The 108 / 112 call buttons are shown even when signed out. |
| Home | Big SOS button, an active-emergency banner, open vital alerts, the next appointment, latest vitals and the last sync time. |
| SOS | Call 108 / Call 112 always shown first. Emergency-type chips and an optional description. Location: GPS for up to 8 s, then a fix from the last 5 minutes, then network location (7 s). If the fix isn't precise, the patient is told to give their address. Live tracking: status headline, hospital and driver call buttons, ETA text, map (`react-native-maps`), status timeline and cancel with a reason. Mirrors `frontend/src/pages/patient/emergency/*`. |
| Vitals | Sync card: provider, "last synced", **Sync now**, per-type counts for the last run and in total. Latest reading per type with its source. A 7-day bar sparkline and alerts. Pull to refresh syncs first. |
| Appointments / Prescriptions | Read-only lists. Booking stays on the web for now. |
| Inbox | Notifications, live over Socket.IO. Tapping one opens the related screen and marks it read. |
| Settings | Health permissions per type, plus history and background access. Connect / review permissions, an auto-sync toggle, open Health Connect / Health, push status, privacy policy and sign out. Developers also get a demo-data toggle. |

Languages: English, Hindi (हिन्दी) and Telugu (తెలుగు), with wording kept in step with the web app (`frontend/src/locales`). See [Languages](#languages).

Accessibility: every control has an `accessibilityLabel` or role, touch targets are at least 48 dp, status changes are announced through live regions, and nothing relies on colour alone. Layouts are single-column and fit 320 dp-wide phones.

## Architecture

```
index.js                 entry: defines the background task, then expo-router
app.config.js            native config + config plugins (no android/ or ios/ committed)
eas.json                 build profiles: development, development-simulator, preview, production
src/app/                 routes (Expo Router)
  _layout.js             providers, auth guard (Stack.Protected), push-tap navigation
  sign-in.js, appointments.js, prescriptions.js
  (tabs)/index.js, vitals.js, sos.js, inbox.js, settings.js
src/api/client.js        envelope handling, X-Client: mobile, refresh-on-401 (pure, unit tested)
src/api/tokenStore.js    expo-secure-store (Keychain / Keystore, AFTER_FIRST_UNLOCK)
src/api/index.js         app client + endpoint helpers
src/auth/AuthContext.js  session restore (works offline with a cached user), login/logout
src/realtime/socket.js   socket.io-client, auth callback re-reads the token on every reconnect
src/push/push.js         channels, permission, Expo token -> POST /api/devices
src/health/
  vitalTypes.js          backend types + canonical units
  mappers/common.js      unit conversion, source kind, reading builder, daily steps, HR thinning
  mappers/healthConnect.js, mappers/healthKit.js   record -> reading (pure, unit tested)
  providers/healthConnect.js, healthKit.js, mock.js
  sync/engine.js         incremental per-type cursors, 500-per-batch upload, retry, budget
  sync/retry.js, sync/stateStore.js
  syncService.js         one run at a time; used by foreground, pull-to-refresh, background
  backgroundSync.js      expo-background-task definition + registration
  HealthSyncContext.js   UI state
```

### Languages

- `i18next` + `react-i18next`, set up in `src/i18n/`. Translations live in `src/locales/{en,hi,te}/{common,auth,sos,home,health,care,settings}.json` and are all bundled, so every language works offline (SOS included).
- **Which language:** the choice saved on the phone (AsyncStorage `am.language`) → the account's `preferredLanguage` after sign-in or session restore → the phone's language if it is Hindi or Telugu (`expo-localization`) → English.
- **Switching** (Settings, and on the sign-in screen): each language is shown in its own script. The change applies at once, is saved on the phone and, when signed in, sent with `PUT /api/auth/preferences`. A choice made while signed out, or one the server couldn't save, is sent at the next sign-in (`src/i18n/languageSync.js`).
- Dates and numbers use `Intl` with `en-IN` / `hi-IN` / `te-IN`: Latin digits and Indian grouping (12,34,567). 108 / 112, SOS, units and numbers stay as digits and symbols in every language.
- Plurals use `_one` / `_other` keys with `count`. Hermes may lack `Intl.PluralRules`, so `src/i18n/pluralRules.js` installs a small CLDR fallback for en/hi/te.
- Messages the app writes itself are translated (`src/lib/errors.js`); messages from the server are shown as returned.
- iOS permission prompts (location, HealthKit) are translated through `app.config.js` `locales` (`src/locales/native/*.json`). On Android 13+ the app also appears in the system's per-app language settings.
- Tests: `localeParity.test.js` (same keys, plural forms and `{{placeholders}}` in every language; 108/112 kept in SOS text), `noRawText.test.js` (fails on hard-coded English in `src/app` and `src/components`), `language.test.js` (language choice and sync, plural rules, formatting).
- **Adding a string:** add the key to all three languages (the parity test fails otherwise) and use `t("namespace:key")`; never join translated fragments, use one key with `{{placeholders}}`.

### Health sync

- **Providers.** `healthConnect` (Android) uses `react-native-health-connect` v4, which ships its own Expo config plugin. `healthKit` (iOS) uses `@kingstinct/react-native-healthkit` v16. `mock` is for Expo Go and simulators. Native modules are `require`d lazily, so Expo Go never loads them.
- **Why `@kingstinct/react-native-healthkit`.** It is actively maintained: v16.2.0 was published in Oct 2026, it is built on Nitro modules for the New Architecture, and it has typed queries, statistics and anchors plus its own Expo config plugin. `react-native-health` was last published in Oct 2024 (v1.19), predates the New Architecture and needs manual Info.plist setup.
- **Types read.** HeartRate, RestingHeartRate, OxygenSaturation, BloodPressure, BodyTemperature, RespiratoryRate, Steps (daily aggregate), SleepSession (minutes asleep), Weight, BloodGlucose, and HRV: `HeartRateVariabilityRmssd` on Android and SDNN on iOS. Apple only records SDNN; both are sent as `HRV` in ms.
- **Mapping to the backend** (`backend/src/modules/vitals/vital.service.js` `normalizeReading`):
  - Units are converted on the phone: °F→°C, lb/g→kg, mmol/L→mg/dL (×18.0), SpO2 fraction→%.
  - Implausible values are dropped locally, using the same ranges as the server.
  - `source.kind`:
    - `MANUAL` if the value was typed in (`recordingMethod` / `HKWasUserEntered`);
    - `WEARABLE` for a watch, ring, band or strap;
    - `CLINICAL_DEVICE` for BP, glucose, temperature or weight from any other device;
    - `WEARABLE` otherwise.
  - `source.app` is `HEALTH_CONNECT`, `HEALTHKIT` or `DEMO_MOCK`. `source.device` is the device or source name.
  - `externalId` comes from the platform record id: `hc:<id>`, `hc:<id>:<sampleTime>` for heart-rate series, `hk:<uuid>`, or `hc|hk:steps:YYYY-MM-DD`.
  - **BP pairing (iOS).** Each systolic sample is matched with the diastolic from the same source within 1 s. Unpaired halves are dropped.
  - **Heart rate** is thinned to one sample per minute, keeping the most extreme one so short spikes are not lost.
  - **Steps** are one total per *completed* local day, stamped at local noon. Health Connect and HealthKit aggregation removes phone and watch double counting. Today's total is not sent, because once uploaded it could never be corrected (the server de-duplicates by externalId).
  - **Sleep:**
    - Android: one reading per session (minutes asleep, excluding awake and out-of-bed stages).
    - iOS: one reading per asleep segment. The server sums SLEEP per day.
- **Incremental sync** (`sync/engine.js`):
  - Per-type cursor: each run re-reads from cursor − 6 h, because watches deliver readings late. It skips ids already sent, which are remembered for about 42 h.
  - History is read in 24 h windows and the cursor advances after each window, so a 30-day backfill or an interrupted background run resumes where it stopped.
  - Uploads go to `POST /api/vitals/batch` in batches of 500 or fewer, in time order. Ids are recorded after every successful batch, so a crash never causes a re-send.
  - Retries: 3, with exponential backoff and jitter (about 1 s, 2 s, 4 s), only for offline, 429 and 5xx errors.
  - A 401 or a network outage stops the run. A failed read for one type (for example, permission revoked) does not stop the other types.
  - Readings the server rejects are not re-sent.
  - State is kept per user in AsyncStorage.
- **History.**
  - Health Connect only lets an app read 30 days back unless it has `READ_HEALTH_DATA_HISTORY`. We request that permission; without it we backfill 29 days, with it 90.
  - HealthKit backfills 90 days. Demo data backfills 14 days.
- **When sync runs:**
  - after sign-in and after connecting;
  - when the app comes to the foreground (at most every 2 minutes);
  - on pull-to-refresh and "Sync now" (Home and Vitals);
  - in the background via `expo-background-task` (WorkManager or BGTaskScheduler, minimum interval 15 minutes).
  - Background runs have a 20 s budget and resume next time.

### Background limits (be honest with patients)

- **Android.**
  - WorkManager's minimum period is 15 minutes.
  - Doze, battery saver and OEM battery managers (Xiaomi/MIUI, Oppo/ColorOS, Vivo, Realme, Samsung "sleeping apps") delay or kill runs.
  - Health Connect reads while the app is not in the foreground need **READ_HEALTH_DATA_IN_BACKGROUND**. It is requested, and Settings shows whether it was granted. Without it, data syncs when the app is opened.
- **iOS.**
  - BGTaskScheduler decides when to run: often hourly or less, and more often for apps the user opens often.
  - It never runs after the user force-quits the app, and each run gets about 30 s.
  - We do not yet use HealthKit background delivery (observer queries), although the entitlement is enabled; see Unfinished.
- **Neither platform is real-time.** Alerts on vitals are informational, and the SOS flow plus 108 / 112 remain the emergency path.

### Sessions

- Login sends `X-Client: mobile`. If the response includes `refreshToken` (a parallel backend stream is adding `POST /api/auth/refresh`), it is stored in SecureStore.
- On a 401, the client refreshes once (concurrent requests share the refresh), stores any rotated refresh token, and retries the request once.
- With no refresh token (today's backend), or a refused refresh, the session is cleared and the sign-in screen says "Your session has expired".
- A refresh that fails only because the phone is offline does **not** sign the patient out.
- The socket's `auth` callback reads the current token on every reconnect. A connect error caused by authentication triggers one refresh attempt.

### Push notifications

- The backend saves every notification and, through `backend/src/services/push.js`, pushes it to the user's devices registered with `POST /api/devices`.
- Android channels:
  - `critical`: max importance, sound, vibration, lock screen, bypasses Do Not Disturb when allowed. Used for CRITICAL vital alerts and "no hospital available".
  - `alerts`: HIGH.
  - `default`.
- iOS CRITICAL notifications are sent as `time-sensitive`. True critical alerts need an Apple entitlement we don't have.
- Tapping a notification opens SOS, Vitals, Appointments, Prescriptions or Inbox, depending on its data.
- Sign-out calls `DELETE /api/devices/:token`.

## Running it

```bash
cd mobile
cp .env.example .env      # set EXPO_PUBLIC_API_URL (Android emulator: http://10.0.2.2:5000)
npm install
npm test                  # Jest (jest-expo): mappers, sync engine, retry, API client, SOS helpers, i18n
```

Start the backend (`cd backend && npm run demo` gives demo accounts; sign in as `patient@demo.arogya` / `Demo@12345`).

### Expo Go (UI work, mock health provider)

```bash
npx expo start            # scan the QR code with Expo Go
```

- Health Connect and HealthKit **cannot** run in Expo Go. Settings shows "not available".
- For developers (`__DEV__` builds only), Settings has **Demo data**. It produces deterministic made-up readings tagged `source.app = "DEMO_MOCK"` and "Demo data (not a real measurement)". Use it only with test accounts.
- Push: Expo Go on Android can't receive remote push (SDK 53+). iOS Expo Go can, if `EAS_PROJECT_ID` is set.
- Maps work in Expo Go.

### Development build (real Health Connect / HealthKit)

Health data, background tasks, Android push and maps with your own key all need a development build.

```bash
npx eas-cli@latest login
npx eas-cli@latest init                  # creates the EAS project; put the id in .env as EAS_PROJECT_ID

# Cloud builds (no Android Studio / Xcode needed)
npx eas-cli@latest build --profile development --platform android   # installable APK
npx eas-cli@latest build --profile development --platform ios       # needs an Apple Developer account; device must be registered (eas device:create)
npx eas-cli@latest build --profile development-simulator --platform ios

npx expo start --dev-client              # then open the dev build on the phone

# Or local native builds
npx expo prebuild --clean                # generates android/ and ios/ from app.config.js (git-ignored)
npx expo run:android                     # needs Android Studio + SDK 36; Health Connect needs a device/emulator with Play services
npx expo run:ios --device                # macOS + Xcode; HealthKit capability is added by the config plugin
```

- On an Android emulator, install Health Connect from the Play Store (Android 13 and below; it is built in from Android 14). Add data with Health Connect's own test app or a Fit / Samsung Health sync.
- In the iOS Simulator, add samples by hand in the Health app.
- `preview` and `production` profiles set `EXPO_PUBLIC_API_URL` to the staging and production APIs. Adjust them in `eas.json`.

### Bundle check (what CI can do without a device)

```bash
npx expo-doctor
npx expo export --platform android
npx expo export --platform ios
```

## Store submission checklist

**Google Play (Health Connect)**
- [ ] Complete the **Health apps declaration** in Play Console (App content → Health apps). Since 3 Sep 2026 this is in Play Console, not the old Google Form.
  - List exactly the read permissions in `app.config.js` and justify each one: remote monitoring by the patient's consented doctors.
  - Justify `READ_HEALTH_DATA_HISTORY` (baseline trends) and `READ_HEALTH_DATA_IN_BACKGROUND` (alerts without opening the app).
- [ ] Health Connect access is allow-listed after approval. Allow about 7 days for review plus 5–7 business days for propagation.
- [ ] A privacy policy URL (`PRIVACY_POLICY_URL`) that covers health data, sharing with doctors, retention, deletion and DPDP rights. It must be reachable from the Play listing and from the Health Connect rationale screen. The config plugin wires the `ACTION_SHOW_PERMISSIONS_RATIONALE` intent and the Android 14+ `VIEW_PERMISSION_USAGE` activity alias to the main activity; see Unfinished.
- [ ] Data safety form: health info, approximate and precise location (SOS only, not shared with third parties except the responding hospital), and the push token.
- [ ] `GOOGLE_MAPS_ANDROID_KEY`, restricted to the release SHA-1 and package `in.arogyamitra.patient`.
- [ ] Target SDK as required by Play at submission time (SDK 58 default).

**Apple App Store (HealthKit)**
- [ ] The HealthKit capability is enabled for `in.arogyamitra.patient` in the Apple Developer portal; EAS does this when it manages credentials.
- [ ] Review notes: explain that health data is read-only, is used only to show the patient their trends and to share with doctors the patient chose, is never used for advertising, and is not stored in iCloud. Say that the app does not diagnose.
- [ ] Provide a demo patient account and steps: Settings → Connect Apple Health.
- [ ] App Privacy "nutrition label": Health and Fitness, Location (SOS), Contact Info (email), linked to the user and not used for tracking.
- [ ] The privacy policy URL is in App Store Connect and in the app (Settings → Privacy policy).
- [ ] Guideline 5.1.3 (health data): do not write false data. We request no write access (`NSHealthUpdateUsageDescription: false`).
- [ ] A medical-advice disclaimer is visible (Vitals screen).

**Both**
- [ ] `EAS_PROJECT_ID` is set so push works.
- [ ] Set production `EXPO_PUBLIC_API_URL` in `eas.json`.
- [ ] Set the backend's `CLIENT_URL` CORS for web only; native apps don't send an Origin header.

## What must be tested on real devices

Nothing here has been run on a phone or simulator yet. Unit tests and `expo export` only prove that the JavaScript is correct and compiles.

1. Health Connect:
   - the permission sheet (including history and background) and `getGrantedPermissions`;
   - `readRecords` paging;
   - `aggregateGroupByPeriod` day boundaries in IST;
   - real record metadata (device type, recording method) from Samsung Health, Fitbit and Google Fit.
2. HealthKit:
   - the authorization sheet;
   - queries with date filters and units (especially `%` for SpO2 and `mmol<…>/L`);
   - BP pairing on Omron / Withings data;
   - sleep stages from Apple Watch.
3. Background sync actually firing:
   - Android, including MIUI/ColorOS battery restrictions and the background-read permission;
   - iOS (use `BackgroundTask.triggerTaskWorkerForTestingAsync()` in a debug build).
4. SOS:
   - GPS indoors and outdoors and the fallbacks;
   - location services off;
   - permission denied;
   - the `tel:` dialer for 108 / 112;
   - live socket updates and reconnect after airplane mode;
   - the map with a real Google Maps key.
5. Push:
   - token registration;
   - critical channel sound and vibration with the phone on silent or Do Not Disturb;
   - tapping a notification from a killed app;
   - DeviceNotRegistered clean-up after uninstalling.
6. Small phones (320 dp wide), large font scale, and TalkBack / VoiceOver navigation of SOS.
7. Health Connect rationale intent: tapping "privacy policy" in the Health Connect permission dialog must show our policy.

## Unfinished / next steps

- **Health Connect rationale screen.** The intent opens the app's main activity, but the JS does not yet detect that action to show the privacy policy directly (Play requires that). This needs a small config plugin or native module that forwards the intent action, or a dedicated rationale activity.
- **HealthKit background delivery** (observer queries plus `enableBackgroundDelivery`) would make iOS sync closer to real time than BGTaskScheduler. The entitlement is already enabled.
- **Anchored queries.** HealthKit anchors and Health Connect `getChanges` tokens would also pick up deletions and edits. Today, a reading deleted on the phone stays on the server.
- **Offline SOS queue / SMS fallback** when there is no data connection. Today the app tells the patient to call 108 / 112.
- **Booking and records upload** from the app. Today these stay on the web.
- **More Indian languages.** English, Hindi and Telugu ship today. Hindi and Telugu text should still be reviewed by native speakers with clinical experience, and on real phones (long Telugu words in tabs and the SOS button).
