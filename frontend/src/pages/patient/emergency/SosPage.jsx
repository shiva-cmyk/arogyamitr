import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Alert, Button, PageHeader } from "../../../components/ui";
import { findActiveEmergency, keys, useEmergencies } from "../patientData";
import { CallButtons } from "./CallButtons";
import { LiveTracking } from "./LiveTracking";
import { SosRequest } from "./SosRequest";
import { statusHeadline } from "./emergencyUtils";

// SAFETY-CRITICAL. The 108/112 buttons render first and unconditionally, so
// no loading state or failure here can stand between a patient and help.
export const SosPage = () => {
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

    const endedHeadline = ended && statusHeadline(ended);

    return (
        <div className="stack">
            <PageHeader
                title={active ? "Your emergency" : "Emergency SOS"}
                description={active ? "Live updates from the hospital and ambulance." : "Get an ambulance from the nearest hospital."}
            />

            <CallButtons />

            {endedHeadline && !active && (
                <div className="row-between alert alert-info" role="status">
                    <div className="stack-sm">
                        <strong>{endedHeadline.title}</strong>
                        {endedHeadline.detail && <span>{endedHeadline.detail}</span>}
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setEnded(null)}>Dismiss</Button>
                </div>
            )}

            {emergencies.isPending && (
                <p className="row subtle" role="status">
                    <span className="spinner" style={{ width: 16, height: 16 }} aria-hidden />
                    Checking for an active emergency…
                </p>
            )}
            {emergencies.isError && !active && (
                <Alert tone="warning" title="Couldn't check for an active emergency">
                    {emergencies.error.message} You can still send an SOS below, or call 108 / 112.{" "}
                    <Button variant="ghost" size="sm" onClick={() => emergencies.refetch()}>Retry</Button>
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
