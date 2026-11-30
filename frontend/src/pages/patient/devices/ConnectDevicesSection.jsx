import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, AlertTriangle, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { Alert, Button } from "../../../components/ui";
import { BluetoothCard } from "./BluetoothCard";
import { ShareVitalsCard } from "./ShareVitalsCard";
import { WearableAccountsCard } from "./WearableAccountsCard";
import "./devices.css";

const RETURN_ERRORS = ["invalid_state", "expired", "denied", "already_linked", "unavailable", "failed"];
const PROVIDERS = ["withings", "terra"];

// Set at build time; the link is hidden when it is not.
const APP_DOWNLOAD_URL = import.meta.env.VITE_APP_DOWNLOAD_URL || "";

// Apple Health and Health Connect / Samsung Health keep data on the
// phone: no website can read them (DECISIONS D1, D18).
const PhoneAppNote = () => {
    const { t } = useTranslation("devices");

    return (
        <Alert tone="info" icon={Smartphone} title={t("phone.title")}>
            <div className="stack-sm">
                <span>{t("phone.body")}</span>
                {APP_DOWNLOAD_URL && (
                    <span>
                        <a href={APP_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">{t("phone.download")}</a>
                    </span>
                )}
            </div>
        </Alert>
    );
};

// After connecting a cloud account the provider sends the browser back to
// /patient/health?connected=<provider> or ?error=<code>&provider=<provider>.
export const OAuthReturnNotice = () => {
    const { t } = useTranslation("devices");
    const queryClient = useQueryClient();
    const [params, setParams] = useSearchParams();
    const connected = params.get("connected");
    const error = params.get("error");
    const slug = PROVIDERS.includes(params.get("provider") || connected) ? params.get("provider") || connected : null;
    const provider = slug ? t(`cloud.providers.${slug}.name`) : "";

    useEffect(() => {
        if (connected) queryClient.invalidateQueries({ queryKey: ["patient", "wearables"] });
    }, [connected, queryClient]);

    if (!connected && !error) return null;

    const dismiss = () =>
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                ["connected", "error", "provider"].forEach((key) => next.delete(key));
                return next;
            },
            { replace: true }
        );

    return connected ? (
        <Alert tone="success" icon={CheckCircle2} title={t("oauthReturn.connected", { provider })}>
            <Button size="sm" variant="secondary" onClick={dismiss}>{t("oauthReturn.dismiss")}</Button>
        </Alert>
    ) : (
        <Alert tone="danger" icon={AlertTriangle} title={t(`oauthReturn.error.${RETURN_ERRORS.includes(error) ? error : "failed"}`)}>
            <Button size="sm" variant="secondary" onClick={dismiss}>{t("oauthReturn.dismiss")}</Button>
        </Alert>
    );
};

// "Connect a device" on My health: Bluetooth devices straight from the
// browser, cloud watch/fitness accounts, and the phone-only health stores.
// (OAuthReturnNotice is shown at the top of the page, where people land.)
export const ConnectDevicesSection = ({ onManualEntry }) => {
    const { t } = useTranslation("devices");

    return (
        <section className="stack device-section" aria-labelledby="connect-devices-heading">
            <div className="stack-sm">
                <h2 id="connect-devices-heading">{t("section.title")}</h2>
                <p className="muted">{t("section.intro")}</p>
            </div>
            <div className="device-grid">
                <BluetoothCard onManualEntry={onManualEntry} />
                <WearableAccountsCard />
            </div>
            <ShareVitalsCard />
            <PhoneAppNote />
        </section>
    );
};
