import { Link } from "react-router-dom";
import { Pill } from "lucide-react";

import { formatDate } from "../../lib/format";
import { Badge, Card, EmptyState, QueryState } from "../../components/ui";
import { useMedications } from "./careData";

const isToday = (date) => new Date(date).toDateString() === new Date().toDateString();

// Dashboard summary: the next dose and how today is going.
export const MedicinesCard = () => {
    const medications = useMedications({ refetchInterval: 60000 });

    return (
        <Card title="Medicines" actions={<Link to="/patient/medicines">Open</Link>}>
            <QueryState
                query={medications}
                isEmpty={(data) => !data || data.schedules.length === 0}
                empty={
                    <EmptyState
                        icon={Pill}
                        title="No medicines yet"
                        description="Prescribed medicines appear here with reminders."
                        action={<Link className="btn btn-secondary btn-sm" to="/patient/medicines">Add a medicine</Link>}
                    />
                }
            >
                {({ summary, nextDose }) => (
                    <div className="stack-sm">
                        {summary.due > 0 && (
                            <div className="row-between">
                                <strong>{summary.due === 1 ? "1 dose is due now" : `${summary.due} doses are due now`}</strong>
                                <Link className="btn btn-primary btn-sm" to="/patient/medicines">Mark taken</Link>
                            </div>
                        )}
                        {nextDose ? (
                            <span>
                                Next: <strong>{nextDose.name}</strong> {nextDose.dosage}{" "}
                                {isToday(nextDose.scheduledFor) ? "today" : `on ${formatDate(nextDose.scheduledFor)}`} at {nextDose.time}
                            </span>
                        ) : (
                            <span className="subtle">No more doses scheduled.</span>
                        )}
                        {summary.total > 0 && (
                            <div className="row" style={{ gap: 6 }}>
                                <Badge tone="success">{summary.taken} taken</Badge>
                                {summary.missed > 0 && <Badge tone="danger">{summary.missed} missed</Badge>}
                                <span className="subtle">of {summary.total} today</span>
                            </div>
                        )}
                    </div>
                )}
            </QueryState>
        </Card>
    );
};
