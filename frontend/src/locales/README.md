# Translations (English, हिन्दी, తెలుగు)

The web app ships in English (`en`), Hindi (`hi`) and Telugu (`te`). Each
folder holds one JSON file per namespace; see `CONVENTIONS.md` for how keys
are used in code. The mobile app (`mobile/src/locales`) and the backend's
notification/SMS texts (`backend/src/i18n`) follow the same wording.

## Before launch: clinical language review

The Hindi and Telugu texts were written for patients with modest literacy:
plain words, short sentences, medical terms with the familiar English or
abbreviation alongside (e.g. "रक्तचाप (BP)", "రక్తపోటు (BP)"). They have
**not yet been reviewed by native speakers**. Before launch, every string
must be reviewed by native-speaking clinicians (a doctor or nurse for each
language), starting with the safety-critical keys below, and the review
recorded in `docs/DECISIONS.md`.

## Safety-critical keys

These must stay complete, unambiguous and never shorter in meaning than the
English. Any change to the English requires the same change in `hi`/`te`
(and a fresh review).

| Area | Keys |
|------|------|
| Medical disclaimer | `common:disclaimer.medical` |
| Shell SOS button | `common:shell.emergencySos`, `common:shell.sos` |
| Status names used in SOS tracking | `common:enum.status.*` (`REQUESTED` … `NO_HOSPITAL_AVAILABLE`), `common:enum.emergencyType.*` |
| SOS screen, 108/112 prompts | `emergency:call.*`, `emergency:request.*`, `emergency:page.checkFailed*`, `emergency:geoError.*`, `emergency:headline.*`, `emergency:tracking.*`, `emergency:cancel.*`, `emergency:nearby.*` |
| Critical vital alerts | `care:health.add.criticalAdvice`, `care:health.add.warningAdvice`, `care:health.alertsTitle`, `doctor:alerts.description`, `doctor:monitoring.rule.*`, `doctor:monitoring.wearableDisclaimer` |
| Caregiver SOS & consent | `care:family.sos.*`, `care:person.sos.*`, `care:scopes.*`, `care:family.invite.intro`, `care:family.invitations.*`, `care:actingFor.*`, `care:family.actingAlert.*` |
| Connected devices (D18) | `devices:section.intro` (not a diagnosis), `devices:ble.unsupported.*`, `devices:ble.streamNote`, `devices:ble.rejected`, `devices:ble.uploadFailed`, `devices:ble.errors.*`, `devices:ble.actingFor`, `devices:cloud.confirm.body`, `devices:phone.body`; device alerts reuse `care:health.add.criticalAdvice` / `warningAdvice` |
| Medicines | `care:medicines.safety`, `care:medicines.review.*`, `care:dose.MISSED`, `care:medicines.missedCount_*` |
| AI report reading | `patient:analysis.results.warning`, `patient:analysis.results.disclaimer`, `patient:analysis.results.notMatched`, `patient:aiConsent.*` |
| Consent, sharing & data rights | `auth:register.consent`, `legal:*` (whole privacy notice), `patient:privacy.how.body`, `patient:privacy.revoke.body`, `patient:privacy.share.autoEnd`, `patient:booking.shareRecords`, `patient:booking.shareIncludes`, `patient:dataRights.*`, `patient:abha.*` |
| Telemedicine | `consult:notForEmergencies`, `consult:patientNotice.body`, `consult:consent.*`, `consult:media.*` |
| Prescriptions | `doctor:rx.guidelinesNote`, `doctor:rx.drugListHelp*`, `doctor:rx.allergiesNotShared`, `doctor:rx.recordedAllergies`, `doctor:record.allergies` |
| Hospital emergency console | `hospital:cards.incoming.*`, `hospital:cards.timeUp`, `hospital:cards.answerWithin`, `hospital:cards.assign.*`, `hospital:cards.complete.*`, `hospital:console.*`, `hospital:capacity.*` |
| Ambulance driver | `driver:headline.*`, `driver:steps.*`, `driver:gps.*`, `driver:patient.*`, `driver:call.*`, `driver:confirmComplete.*` |
| Account security | `auth:forgot.sentBody`, `auth:reset.*`, `account:signOutEverywhere.*` |

Server side (`backend/src/i18n/*.json`): `emergency.noHospital.*`,
`sms.*`, `vitals.alert.critical.*`, `caregiver.vitalAlert.critical.*`,
`caregiver.sos.*`, `emergency.incoming.title`. AI service
(`ai-service/app/services/document_extractor.py`): the hi/te
`LANGUAGE_INSTRUCTIONS`, `medical_notice` and summary templates.

## Checks

- `npm run check:locales` fails when `hi`/`te` miss a key that `en` has, have
  extra or empty keys, or drop an `{{interpolation}}`.
- `npm run lint` runs `local/no-raw-text`, which flags untranslated text in
  JSX (text, user-facing attributes, label-like object keys, `confirm()`).
- `npm run test:i18n` runs both plus the rule's own self-test.

Keep in English on purpose: server data (names, medicines, notes),
values sent to the server (e.g. SOS cancel reasons, prescription
suggestions), the word typed to confirm account deletion ("DELETE"), and
brand/unit tokens (SOS, 108, 112, ABHA, BP, SpO₂, mmHg).
