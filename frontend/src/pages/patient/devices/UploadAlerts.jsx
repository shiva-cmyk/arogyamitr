import { AlertTriangle } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { Alert, Button } from "../../../components/ui";
import { vitalAlertText } from "../../../lib/vitals";

// Alerts the server raised for uploaded readings. Critical ones carry the
// same 108 / 112 advice as manual entry (care:health.add.criticalAdvice).
export const UploadAlerts = ({ alerts, onDismiss }) => {
    const { t } = useTranslation("care");

    if (!alerts.length) return null;

    const critical = alerts.some((alert) => alert.severity === "CRITICAL");

    return (
        <Alert tone="danger" icon={AlertTriangle} title={vitalAlertText(alerts[0])}>
            <div className="stack-sm">
                <span>
                    {critical ? (
                        <Trans
                            t={t}
                            i18nKey="health.add.criticalAdvice"
                            components={{ call108: <a href="tel:108" />, call112: <a href="tel:112" /> }}
                        />
                    ) : (
                        t("health.add.warningAdvice")
                    )}
                </span>
                {onDismiss && (
                    <span>
                        <Button size="sm" variant="secondary" onClick={onDismiss}>{t("health.add.ok")}</Button>
                    </span>
                )}
            </div>
        </Alert>
    );
};
