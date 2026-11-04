import { Building2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../lib/api";
import { Alert, Button, Card, EmptyState, QueryState } from "../../../components/ui";
import { keys } from "../patientData";
import { PhoneLink } from "./CallButtons";
import { distanceKm, formatDistance } from "./emergencyUtils";

// Lets the patient send their SOS to a specific hospital when automatic
// routing found none (or failed).
export const NearbyHospitals = ({ emergency }) => {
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
            title="Send your SOS to a hospital"
            actions={
                <Button variant="secondary" size="sm" loading={retry.isPending} onClick={() => retry.mutate()}>
                    Try nearest again
                </Button>
            }
        >
            <div className="stack">
                {error && <Alert tone="danger" title="That didn't work">{error.message} Please call 108 or 112.</Alert>}
                <QueryState
                    query={hospitals}
                    empty={
                        <EmptyState
                            icon={Building2}
                            title="No emergency hospitals found within 10 km"
                            description="Please call 108 or 112 now."
                        />
                    }
                >
                    {(items) => (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                            {items.map((hospital) => {
                                const distance = formatDistance(
                                    distanceKm(emergency.patientLocation?.coordinates, hospital.location?.coordinates)
                                );
                                return (
                                    <li key={hospital._id} className="list-item" style={{ flexWrap: "wrap", alignItems: "center" }}>
                                        <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 180 }}>
                                            <strong>{hospital.hospitalName}</strong>
                                            <span className="subtle">
                                                {[distance, hospital.address?.city].filter(Boolean).join(" · ")}
                                            </span>
                                        </div>
                                        <div className="row" style={{ gap: "var(--space-2)" }}>
                                            <PhoneLink phone={hospital.phone} label="Call" />
                                            <Button
                                                size="sm"
                                                variant="danger"
                                                loading={select.isPending && select.variables === hospital._id}
                                                disabled={select.isPending}
                                                onClick={() => select.mutate(hospital._id)}
                                            >
                                                Send SOS here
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
