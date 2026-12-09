import { useState } from "react";
import { Info, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import "./demoBanner.css";

// A strip at the very top of the page saying that this deployment is a
// public demo with sample data. It only exists when the bundle was built
// with VITE_DEMO_BANNER=true (see render.yaml / docs/DEPLOYMENT.md), so a
// real deployment never ships it.
const ENABLED = import.meta.env.VITE_DEMO_BANNER === "true";
const DISMISSED_KEY = "arogya-demo-banner-dismissed";

const wasDismissed = () => {
    try {
        return window.localStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
        // Private browsing can refuse storage; show the notice then.
        return false;
    }
};

export const DemoBanner = () => {
    const { t } = useTranslation("common");
    const [dismissed, setDismissed] = useState(wasDismissed);

    if (!ENABLED || dismissed) {
        return null;
    }

    const hide = () => {
        setDismissed(true);
        try {
            window.localStorage.setItem(DISMISSED_KEY, "1");
        } catch {
            // Nothing to remember; the notice returns on the next page load.
        }
    };

    return (
        <aside className="demo-banner" aria-label={t("demo.label")}>
            <Info size={16} aria-hidden className="demo-banner-icon" />
            <p className="demo-banner-text">{t("demo.banner")}</p>
            <button
                type="button"
                className="demo-banner-close"
                onClick={hide}
                aria-label={t("demo.dismiss")}
            >
                <X size={16} aria-hidden />
            </button>
        </aside>
    );
};
