import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Alert, Button, PageHeader } from "../../../components/ui";
import { findActiveEmergency, keys, useEmergencies } from "../patientData";
import { CallButtons } from "./CallButtons";
import { LiveTracking } from "./LiveTracking";
import { SosRequest } from "./SosRequest";
import { statusHeadline } from "./emergencyUtils";

// SAFETY-CRITICAL. The 108/112 buttons render first and unconditionally, so
// no loading state or failure here can stand between a patient and help.
export const SosPage = () => {
    const { t } = useTranslation("emergency");
    const queryClient = useQueryClient();
    const [ended, setEnded] = useState(null);

    // Polling backs up the socket in case live updates are missed.
    const emergencies = useEmergencies({
        refetchInterval: 15000,
        refetchIntervalInBackground: true,
    });
    const active = findActiveEmergency(emergencies.data);

    const onCreated = (emergency) => {
        setEnded(null);
        queryClient.setQueryData(keys.emergencies, (list) => [
            emergency,
            ...(list || []).filter((item) => item._id !== emergency._id),
        ]);
        // Refetch for the populated hospital (name, phone).
        queryClient.invalidateQueries({ queryKey: keys.emergencies });
    };

    const endedHeadline = ended && statusHeadline(ended, t);

    return (
        <div className="stack">
            <PageHeader
                title={active ? t("page.titleActive") : t("page.titleNew")}
                description={active ? t("page.descriptionActive") : t("page.descriptionNew")}
            />

            <CallButtons />

            {endedHeadline && !active && (
                <div className="row-between alert alert-info" role="status">
                    <div className="stack-sm">
                        <strong>{endedHeadline.title}</strong>
                        {endedHeadline.detail && <span>{endedHeadline.detail}</span>}
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setEnded(null)}>{t("page.dismiss")}</Button>
                </div>
            )}

            {emergencies.isPending && (
                <p className="row subtle" role="status">
                    <span className="spinner" style={{ width: 16, height: 16 }} aria-hidden />
                    {t("page.checking")}
                </p>
            )}
            {emergencies.isError && !active && (
                <Alert tone="warning" title={t("page.checkFailedTitle")}>
                    {t("page.checkFailedBody", { message: emergencies.error.message })}{" "}
                    <Button variant="ghost" size="sm" onClick={() => emergencies.refetch()}>{t("common:actions.retry")}</Button>
                </Alert>
            )}

            {active ? (
                <LiveTracking key={active._id} emergency={active} onEnded={setEnded} />
            ) : (
                <SosRequest onCreated={onCreated} />
            )}
        </div>
    );
};
