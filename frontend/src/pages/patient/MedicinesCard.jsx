import { Link } from "react-router-dom";
import { Pill } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { formatDate } from "../../lib/format";
import { Badge, Card, EmptyState, QueryState } from "../../components/ui";
import { useMedications } from "./careData";

const isToday = (date) => new Date(date).toDateString() === new Date().toDateString();

// Dashboard summary: the next dose and how today is going.
export const MedicinesCard = () => {
    const { t } = useTranslation("care");
    const medications = useMedications({ refetchInterval: 60000 });

    return (
        <Card title={t("medicines.card.title")} actions={<Link to="/patient/medicines">{t("common:actions.open")}</Link>}>
            <QueryState
                query={medications}
                isEmpty={(data) => !data || data.schedules.length === 0}
                empty={
                    <EmptyState
                        icon={Pill}
                        title={t("medicines.card.emptyTitle")}
                        description={t("medicines.card.emptyText")}
                        action={
                            <Link className="btn btn-secondary btn-sm" to="/patient/medicines">
                                {t("medicines.card.addMedicine")}
                            </Link>
                        }
                    />
                }
            >
                {({ summary, nextDose }) => (
                    <div className="stack-sm">
                        {summary.due > 0 && (
                            <div className="row-between">
                                <strong>{t("medicines.card.dueNow", { count: summary.due })}</strong>
                                <Link className="btn btn-primary btn-sm" to="/patient/medicines">
                                    {t("medicines.card.markTaken")}
                                </Link>
                            </div>
                        )}
                        {nextDose ? (
                            <span>
                                {isToday(nextDose.scheduledFor) ? (
                                    <Trans
                                        t={t}
                                        i18nKey="medicines.card.nextToday"
                                        values={{ name: nextDose.name, dosage: nextDose.dosage || "", time: nextDose.time }}
                                        components={{ strong: <strong /> }}
                                    />
                                ) : (
                                    <Trans
                                        t={t}
                                        i18nKey="medicines.card.nextOnDate"
                                        values={{
                                            name: nextDose.name,
                                            dosage: nextDose.dosage || "",
                                            date: formatDate(nextDose.scheduledFor),
                                            time: nextDose.time,
                                        }}
                                        components={{ strong: <strong /> }}
                                    />
                                )}
                            </span>
                        ) : (
                            <span className="subtle">{t("medicines.card.noMoreDoses")}</span>
                        )}
                        {summary.total > 0 && (
                            <div className="row" style={{ gap: 6 }}>
                                <Badge tone="success">{t("medicines.takenCount", { count: summary.taken })}</Badge>
                                {summary.missed > 0 && (
                                    <Badge tone="danger">{t("medicines.missedCount", { count: summary.missed })}</Badge>
                                )}
                                <span className="subtle">{t("medicines.card.ofTotalToday", { count: summary.total })}</span>
                            </div>
                        )}
                    </div>
                )}
            </QueryState>
        </Card>
    );
};
