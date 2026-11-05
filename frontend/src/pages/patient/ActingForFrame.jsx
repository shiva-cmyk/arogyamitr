import { useId } from "react";
import { useLocation } from "react-router-dom";
import { UsersRound } from "lucide-react";

import { useActingFor } from "../../lib/actingFor";
import { Button } from "../../components/ui";
import { useDependants, useSwitchActingFor } from "./careData";
import "./care.css";

// Pages that act for a dependant when one is selected. The Family page and
// notifications are always about the signed-in person.
const OWN_ONLY_PATHS = ["/patient/family"];

const Switcher = ({ current }) => {
    const dependants = useDependants();
    const switchTo = useSwitchActingFor();
    const id = useId();

    const options = dependants.data || [];

    return (
        <div className="row" style={{ gap: "var(--space-2)" }}>
            <label htmlFor={id} className="visually-hidden">
                Switch person
            </label>
            <select
                id={id}
                className="select acting-select"
                value={current.patientId}
                onChange={(event) => {
                    const next = options.find((d) => d._id === event.target.value);
                    switchTo(next || null);
                }}
            >
                <option value="">Myself</option>
                {options.map((d) => (
                    <option key={d._id} value={d._id}>
                        {d.name}
                    </option>
                ))}
                {!options.some((d) => d._id === current.patientId) && (
                    <option value={current.patientId}>{current.name}</option>
                )}
            </select>
            <Button variant="secondary" size="sm" onClick={() => switchTo(null)}>
                Back to me
            </Button>
        </div>
    );
};

// Wraps every patient page: shows a persistent banner while the signed-in
// guardian is acting for a dependant.
export const ActingForFrame = ({ children }) => {
    const actingFor = useActingFor();
    const { pathname } = useLocation();
    const ownOnly = OWN_ONLY_PATHS.some((path) => pathname.startsWith(path));

    return (
        <>
            {actingFor && (
                <div className="acting-banner" role="status" aria-live="polite">
                    <UsersRound size={22} aria-hidden />
                    <div className="stack-sm" style={{ gap: 2, flex: 1, minWidth: 180 }}>
                        <strong>Acting for {actingFor.name}</strong>
                        <span className="acting-hint">
                            {ownOnly
                                ? "Family settings on this page are always your own."
                                : "Bookings, reports, vitals, medicines and SOS on these pages are for them."}
                        </span>
                    </div>
                    <Switcher current={actingFor} />
                </div>
            )}
            {children}
        </>
    );
};
