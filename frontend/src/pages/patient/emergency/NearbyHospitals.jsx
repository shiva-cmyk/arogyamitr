import { Building2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../../lib/api";
import { Alert, Button, Card, EmptyState, QueryState } from "../../../components/ui";
import { keys } from "../patientData";
import { PhoneLink } from "./CallButtons";
import { distanceKm, formatDistance } from "./emergencyUtils";

// Lets the patient send their SOS to a specific hospital when automatic
// routing found none (or failed).
export const NearbyHospitals = ({ emergency }) => {
    const { t } = useTranslation("emergency");
    const queryClient = useQueryClient();
    const id = emergency._id;

    const hospitals = useQuery({
        queryKey: ["patient", "emergency-nearby", id],
        queryFn: () => api(`/emergencies/${id}/nearby-hospitals`),
        refetchInterval: 30000,
    });

    const refresh = () => {
        queryClient.invalidateQueries({ queryKey: keys.emergencies });
        queryClient.invalidateQueries({ queryKey: ["patient", "emergency-nearby", id] });
    };

    const select = useMutation({
        mutationFn: (hospitalId) =>
            api(`/emergencies/${id}/select-hospital`, { method: "PUT", body: { hospitalId } }),
        onSuccess: refresh,
        onError: refresh,
    });

    const retry = useMutation({
        mutationFn: () => api(`/emergencies/${id}/send-nearby`, { method: "POST" }),
        onSuccess: refresh,
        onError: refresh,
    });

    const error = select.error || retry.error;

    return (
        <Card
            title={t("nearby.title")}
            actions={
                <Button variant="secondary" size="sm" loading={retry.isPending} onClick={() => retry.mutate()}>
                    {t("nearby.tryNearest")}
                </Button>
            }
        >
            <div className="stack">
                {error && (
                    <Alert tone="danger" title={t("nearby.failedTitle")}>
                        {t("nearby.failedBody", { message: error.message })}
                    </Alert>
                )}
                <QueryState
                    query={hospitals}
                    empty={
                        <EmptyState
                            icon={Building2}
                            title={t("nearby.emptyTitle")}
                            description={t("nearby.emptyDescription")}
                        />
                    }
                >
                    {(items) => (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                            {items.map((hospital) => {
                                const distance = formatDistance(
                                    distanceKm(emergency.patientLocation?.coordinates, hospital.location?.coordinates),
                                    t
                                );
                                const city = hospital.address?.city;
                                const where =
                                    distance && city
                                        ? t("nearby.distanceAndCity", { distance, city })
                                        : distance || city || "";
                                return (
                                    <li key={hospital._id} className="list-item" style={{ flexWrap: "wrap", alignItems: "center" }}>
                                        <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 180 }}>
                                            <strong>{hospital.hospitalName}</strong>
                                            <span className="subtle">{where}</span>
                                        </div>
                                        <div className="row" style={{ gap: "var(--space-2)" }}>
                                            <PhoneLink phone={hospital.phone} label={t("call.short")} />
                                            <Button
                                                size="sm"
                                                variant="danger"
                                                loading={select.isPending && select.variables === hospital._id}
                                                disabled={select.isPending}
                                                onClick={() => select.mutate(hospital._id)}
                                            >
                                                {t("nearby.sendHere")}
                                            </Button>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </QueryState>
            </div>
        </Card>
    );
};
