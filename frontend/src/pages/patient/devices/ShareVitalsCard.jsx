import { Link } from "react-router-dom";
import { CheckCircle2, Send, Stethoscope } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../../lib/api";
import { formatDate } from "../../../lib/format";
import { Button, Card, Skeleton } from "../../../components/ui";
import { doctorName, keys, useAppointments } from "../patientData";

const SHARE_DAYS = 30;

// One tap to let a doctor the patient already sees view their readings
// (vitals scope, 30 days, revocable in Privacy & sharing; DECISIONS D7).
export const ShareVitalsCard = () => {
    const { t } = useTranslation("devices");
    const queryClient = useQueryClient();
    const appointments = useAppointments();
    const grants = useQuery({ queryKey: keys.consents, queryFn: () => api("/consents") });

    const share = useMutation({
        mutationFn: (doctorId) =>
            api("/consents", {
                method: "POST",
                body: { doctorId, scopes: ["VITALS"], durationDays: SHARE_DAYS },
            }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.consents }),
    });

    // Doctors from the patient's own appointments and existing grants.
    const doctors = new Map();
    for (const item of [...(appointments.data || []), ...(grants.data || [])]) {
        const doctor = item.doctorId;
        if (doctor?._id && !doctors.has(doctor._id)) doctors.set(doctor._id, doctor);
    }

    const sharingUntil = (doctorId) =>
        (grants.data || []).find(
            (grant) =>
                grant.doctorId?._id === doctorId &&
                grant.effectiveStatus === "ACTIVE" &&
                grant.scopes.includes("VITALS")
        )?.expiresAt;

    const loading = appointments.isPending || grants.isPending;

    return (
        <Card title={<><Send size={18} aria-hidden /> {t("share.title")}</>}>
            <div className="stack">
                <p className="muted">{t("share.intro", { count: SHARE_DAYS })}</p>

                {loading && <Skeleton lines={2} />}

                {!loading && doctors.size === 0 && (
                    <p className="subtle">
                        {t("share.noDoctors")} <Link to="/patient/doctors">{t("share.findDoctor")}</Link>
                    </p>
                )}

                {!loading && doctors.size > 0 && (
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                        {[...doctors.values()].map((doctor) => {
                            const until = sharingUntil(doctor._id);
                            return (
                                <li key={doctor._id} className="list-item" style={{ flexWrap: "wrap", alignItems: "center" }}>
                                    <span className="row" style={{ gap: "var(--space-2)" }}>
                                        <Stethoscope size={18} aria-hidden />
                                        <span>
                                            <strong>{doctorName(doctor)}</strong>
                                            {doctor.specialization && <span className="subtle"> · {doctor.specialization}</span>}
                                        </span>
                                    </span>
                                    {until ? (
                                        <span className="badge badge-success">
                                            <CheckCircle2 size={14} aria-hidden /> {t("share.sharingUntil", { date: formatDate(until) })}
                                        </span>
                                    ) : (
                                        <Button
                                            size="sm"
                                            loading={share.isPending && share.variables === doctor._id}
                                            onClick={() => share.mutate(doctor._id)}
                                        >
                                            <Send size={16} aria-hidden /> {t("share.send")}
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}

                {share.isError && <p className="error" role="alert">{share.error.message}</p>}

                <p className="subtle">
                    {t("share.manage")} <Link to="/patient/privacy">{t("share.privacyLink")}</Link>
                </p>
            </div>
        </Card>
    );
};
