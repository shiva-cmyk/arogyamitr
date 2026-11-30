# Competitive Analysis: Digital Health Platforms

_Research as of 3 Nov 2026. Most competitor detail comes from vendor pages, press items and complaint aggregators. Complaint aggregators are self-reported, small samples. Items marked [UNVERIFIED] were not confirmed against a primary source._

## 1. Comparison

| Platform | Core | Remote monitoring | AI | Emergency | Notable weakness |
|---|---|---|---|---|---|
| **Practo** | Doctor discovery and booking, teleconsults, Practo Plus family subscription | None found | "Care AI" (informational); clinical intelligence layer ([CIO&Leader](https://www.cioandleader.com/?p=35159)) | None | Billing and subscription disputes, doctor no-shows, weak support ([Trustpilot](https://it.trustpilot.com/review/practo.com)) |
| **Apollo 24\|7** | Consults, pharmacy, diagnostics, hospital network | Limited | ProHealth AI 10-year risk score ([Apollo](https://www.apollohospitals.com/apollo-prohealth)) | 1066 ambulance helpline, separate from the app | Late deliveries and refunds ([Voxya](https://voxya.com/company/apollo-24-7-pharmacy-complaints/1254741)) |
| **Tata 1mg** | E-pharmacy, NABL labs, consults | None | Digitises prescriptions and reports | None | Pricing, prescription validation ([App Store](https://apps.apple.com/in/app/id554578419)) |
| **Eka Care** | ABDM PHR, ABHA, Scan & Share, family records | Manual and device vitals logging | Vision-LLM lab parsing to LOINC ([Eka dev](https://developer.eka.care/eka-medai/technologies/lab-report)); EkaScribe ambient scribe | None | Users ask for better document recognition |
| **Apple Health / Watch** | HealthKit store | AFib notifications; hypertension notifications (FDA-cleared Sept 2025) ([9to5Mac](https://9to5mac.com/2025/09/11/apple-watch-hypertension-alerts-feature-receives-fda-clearance/)) | On-device | Medical ID, Emergency SOS, Fall Detection | iOS only, no doctor loop; Health Records not available in India [UNVERIFIED] |
| **Google Health Connect / Fitbit** | On-device Android health store | HR, SpO2, BP, temperature, HRV, sleep | Gemini health coach (US preview, Oct 2025) ([Google](https://blog.google/products-and-platforms/devices/fitbit/personal-health-coach-public-preview/)) | None | Fitbit Web API shut down on 2 Nov 2026 ([Google](https://developers.google.com/health/about)) |
| **ABDM / ABHA** | ABHA ID, HIE-CM consent, HIP/HIU | None | None | None | 90+ crore ABHA accounts and 100+ crore linked records ([IANS](https://ianslive.in/ayushman-bharat-surpasses-90-crore-abha-accounts-nearly-half-are-women--20260530174438)), but low meaningful patient use |
| **RED.Health** | Private ambulance network | None | Planned auto-dispatch | Claims ~8-minute ETA ([Inc42](https://inc42.com/startups/how-red-health-is-breaking-barriers-to-redefine-emergency-medical-response-in-india/)) | Concentrated in metros |
| **108 / 112** | State emergency medical services | None | Haryana AI dispatch pilot | ~12–13 min average response in some states ([Hornbill](https://www.hornbilltv.com/national_news/haryana-112-emergency-response-system-enters-new-phase-with-robust-reforms-/70970)); 108 not integrated with 112 in many states ([CAG](https://cag.gov.in/uploads/download_audit_report/2024/06-Chapter-III-069b809d2b80a42.67132610.pdf)) | No medical context reaches responders |
| **Teladoc / Withings / Biofourmis** | Telehealth, chronic care, clinical remote monitoring devices | Cellular BP cuffs, scales ([Withings](https://www.withings.com/de-de/pages/remote-patient-monitoring)) | Risk stratification | None | Remote monitoring economics are hard: Best Buy sold Current Health after a $475M impairment ([Becker's](https://www.beckershospitalreview.com/disruptors/best-buy-divests-home-care-company-it-bought-for-400m)) |

## 2. Gaps and unmet needs

1. No Indian platform links wearable vitals → doctor → ambulance in one loop.
2. ABHA records exist at scale but are rarely acted on; PHR apps mainly store documents.
3. Lab AI explains one report at a time. Trends across labs and over time, and explanations in Indian languages, are rare.
4. Wearable alerts never reach an Indian clinician or caregiver.
5. Emergency response is fragmented, and responders and ERs get no data before the patient arrives.
6. Trust problems with incumbents: billing, refunds, doctor no-shows.
7. Families managing elderly parents remotely are poorly served.
8. Few products are visibly ready for DPDP consent requirements.

## 3. Regulatory and technical constraints

**DPDP Act 2023 and DPDP Rules 2025**
- The Rules were notified in Nov 2025.
- Consent-manager provisions apply from 13 Nov 2026. Most other obligations (notice, itemised consent, security safeguards, breach notification) apply from 13 May 2027 ([KPMG](https://assets.kpmg.com/content/dam/kpmgsites/in/pdf/2025/11/dpdp-rules-2025-guidance-to-dpdp-act-implementation.pdf)).

**Telemedicine Practice Guidelines 2020**
- Only a registered medical practitioner (RMP) may consult or prescribe.
- List O drugs can be prescribed in any mode.
- List A requires video for the first prescription.
- List B drugs are for follow-ups only.
- Drugs on the Prohibited list can never be prescribed via telemedicine.
- AI cannot diagnose or prescribe.

**ABDM integration**
- Register in HFR (facilities) and HPR (professionals).
- M1: ABHA creation and verification.
- M2: become a HIP (care contexts, FHIR R4 bundles).
- M3: become a HIU (consent request and fetch).
- Vendors estimate 6–9 months for M1–M3.

**CDSCO software as a medical device (SaMD)**
- The draft Medical Device Software guidance (Oct 2025) places software with a medical purpose under MDR 2017.
- AI diagnosis or alerting can become regulated. Keep AI informational and clinician-reviewed.

**Smartwatch integration**
- HealthKit and Health Connect are on-device stores reached only through native SDKs, so a web app cannot read them.
- Background sync is batched (about 15 minutes on Android, often hourly on iOS) and is not real-time.
- Watches don't measure BP directly; BP readings come from cuffs or manual entry.
- Fitbit Web API: turned off on 2 Nov 2026. The replacement Google Health API requires a security review.
- Garmin and Withings have partner/public APIs.
- Aggregators: Terra from ~$399/mo; Thryve from ~€499/mo; Junction pricing [UNVERIFIED].

## 4. Recommended differentiators (adopted into the roadmap)

1. Vitals-to-doctor escalation loop.
2. SOS Medical Packet sent to the crew and the ER.
3. Hybrid dispatch with timeout escalation and a 108/112 fallback.
4. Longitudinal lab trends across labs.
5. Multilingual explanations (English, Hindi, Telugu).
6. ABDM HIU pull + HIP push (later phase).
7. Caregiver and family mode.
8. Doctor remote-monitoring worklist with a pre-consult AI summary.
9. Granular consent centre with an access log.
10. Telemedicine-guideline guardrails on e-prescriptions.
11. Device-agnostic native companion app (Health Connect, HealthKit, BLE devices).
12. A source and quality label on every reading.
13. Transparent pricing, refunds and SLA tracking.

**Not verified:** Apple Health Records and satellite SOS availability in India; the exact DPDP 72-hour breach wording; Junction pricing; Samsung BP read access; whether the CDSCO software guidance has been finalised.
