# i18n conventions (web)

Setup lives in `src/i18n.js` (i18next + react-i18next + browser language
detector). Languages: `en`, `hi`, `te`. One JSON file per namespace per
language in `src/locales/<lng>/<ns>.json`; English is bundled, Hindi and
Telugu load lazily.

Namespaces and owners:

| Namespace | Covers |
|-----------|--------|
| `common` | shared actions, states, enum labels (`enum.status.*`, `enum.role.*`, `enum.gender.*`, `enum.day.*`, `enum.emergencyType.*`, `enum.reportType.*`, `enum.resultFlag.*`, `enum.severity.*`, `enum.consentScope.*`, `enum.caregiverScope.*`), vitals (`vital.*`), disclaimer, notifications, app shell |
| `auth` | sign in, register, password reset |
| `patient` | patient home, appointments, booking, doctors, reports, report analysis, prescriptions, profile, ABHA, privacy & sharing, data rights, FHIR export, nav |
| `care` | health (vitals), medicines, family/caregivers, cared-person page, acting-for banner |
| `devices` | "Connect a device" on My health: Bluetooth devices, watch & fitness accounts, phone-app note, OAuth return messages |
| `emergency` | patient SOS, live tracking, nearby hospitals, call buttons |
| `driver` | ambulance driver app |
| `doctor` | doctor area |
| `consult` | consultation room (video/messages), shared by doctor and patient |
| `hospital` | hospital area, emergency console, ambulances |
| `admin` | admin area |
| `account` | account & security page |
| `legal` | privacy notice |

Rules:

- `const { t } = useTranslation("patient")`; keys from another namespace are
  written `t("common:actions.save")`.
- Every component that shows text calls `useTranslation()` (the React
  compiler memoises components, so one that doesn't subscribe won't
  re-render when the language changes).
- Module-level constants (nav items, option lists, label maps) hold keys, not
  text, and are translated at render time. Nav items are
  `{ path, labelKey: "patient:nav.home", icon }`.
- Server enum values: use `lib/labels.js` (`statusLabel`, `genderLabel`,
  `dayLabel`, `emergencyTypeLabel`, `reportTypeLabel`, `resultFlagLabel`,
  `severityLabel`, `consentScopeLabel`, `caregiverScopeLabel`) and
  `vitalLabel` from `lib/vitals.js`. Never `humanize()` text a user reads.
  `<StatusBadge>` already translates.
- Dates and numbers: `lib/format.js` (`formatDate`, `formatDateTime`,
  `formatTime`, `formatRelative`, `formatCurrency`, `formatNumber`,
  `formatDateParts`, `activeLocale()`); never hard-code `"en-IN"`.
- Whole sentences per key with `{{interpolation}}`; never concatenate
  translated fragments. Use `<Trans>` for sentences containing links or
  markup. Plurals: `key_one` / `key_other` with `t("key", { count })`.
- Server error messages are shown as returned (`lib/api.js` maps the most
  common ones to `common:serverErrors.*`).
- `npm run lint` enforces `local/no-raw-text` (see `eslint-rules/`), and
  `npm run check:locales` fails if `hi`/`te` miss any key that `en` has.
