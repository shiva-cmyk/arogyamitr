import { Phone } from "lucide-react";
import { useTranslation } from "react-i18next";

const WRAP = { whiteSpace: "normal", textAlign: "center", padding: "var(--space-2) var(--space-3)" };

// Direct dial to India's emergency numbers. Shown on every SOS state so a
// failure in the app never leaves the patient without a way to get help.
export const CallButtons = ({ compact = false }) => {
    const { t } = useTranslation("emergency");

    return (
        <div
            className="grid"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "var(--space-3)" }}
            aria-label={t("call.groupLabel")}
            role="group"
        >
            <a href="tel:108" className={`btn btn-danger ${compact ? "" : "btn-lg"}`} style={WRAP}>
                <Phone size={20} aria-hidden /> {t("call.ambulance108")}
            </a>
            <a href="tel:112" className={`btn btn-secondary ${compact ? "" : "btn-lg"}`} style={{ ...WRAP, borderColor: "var(--danger-600)", color: "var(--danger-600)" }}>
                <Phone size={20} aria-hidden /> {t("call.emergency112")}
            </a>
        </div>
    );
};

// `label` is already translated by the caller; the number is the fallback.
export const PhoneLink = ({ phone, label }) =>
    phone ? (
        <a href={`tel:${String(phone).replace(/[^\d+]/g, "")}`} className="btn btn-secondary btn-sm">
            <Phone size={16} aria-hidden /> {label || phone}
        </a>
    ) : null;
