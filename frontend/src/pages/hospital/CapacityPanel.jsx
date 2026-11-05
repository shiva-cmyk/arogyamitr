import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Pencil } from "lucide-react";

import { api } from "../../lib/api";
import { formatTime } from "../../lib/format";
import { Badge, Button, TextField } from "../../components/ui";
import { PROFILE_KEY } from "./hospitalApi";

const toForm = (capacity = {}) => ({
    erBedsAvailable: capacity.erBedsAvailable ?? "",
    icuBedsAvailable: capacity.icuBedsAvailable ?? "",
});

const bedsText = (value) => (value === null || value === undefined ? "Not set" : value);

// Live ER capacity on the console. "Accepting emergencies" is a one-tap
// switch: when off, new SOS requests skip this hospital and any request
// waiting for an answer is passed on immediately.
export const CapacityPanel = ({ hospital }) => {
    const queryClient = useQueryClient();
    const capacity = hospital.emergencyCapacity || {};
    const accepting = capacity.acceptingEmergencies !== false;
    const [editing, setEditing] = useState(false);
    const [form, setForm] = useState(() => toForm(capacity));

    const save = useMutation({
        mutationFn: (body) => api("/hospitals/capacity", { method: "PUT", body }),
        onSuccess: (emergencyCapacity) => {
            queryClient.setQueryData(PROFILE_KEY, (profile) => (profile ? { ...profile, emergencyCapacity } : profile));
            setEditing(false);
        },
    });

    const errors = save.error?.errors || {};
    const parse = (value) => (value === "" ? null : Number(value));

    const submit = (e) => {
        e.preventDefault();
        save.mutate({
            erBedsAvailable: parse(form.erBedsAvailable),
            icuBedsAvailable: parse(form.icuBedsAvailable),
        });
    };

    return (
        <section className="card card-tight stack-sm" aria-labelledby="capacity-title">
            <div className="row-between">
                <h2 id="capacity-title" className="console-column-title" style={{ margin: 0 }}>
                    <BedDouble size={20} aria-hidden /> Live capacity
                </h2>
                {accepting ? (
                    <Badge tone="success">Accepting SOS</Badge>
                ) : (
                    <Badge tone="danger">Not accepting SOS</Badge>
                )}
            </div>

            <label className="switch-row">
                <input
                    type="checkbox"
                    checked={accepting}
                    disabled={save.isPending}
                    onChange={(e) => {
                        save.reset();
                        save.mutate({ acceptingEmergencies: e.target.checked });
                    }}
                />
                <span>
                    <strong>Accepting emergencies</strong>
                    <br />
                    <span className="subtle">
                        Switch off when the ER is full. New SOS requests go to the next hospital, and any waiting
                        for your answer are passed on at once.
                    </span>
                </span>
            </label>

            {editing ? (
                <form className="stack-sm" onSubmit={submit} noValidate>
                    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
                        <TextField
                            label="ER beds free"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            value={form.erBedsAvailable}
                            onChange={(e) => setForm((f) => ({ ...f, erBedsAvailable: e.target.value }))}
                            error={errors.erBedsAvailable}
                        />
                        <TextField
                            label="ICU beds free"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            value={form.icuBedsAvailable}
                            onChange={(e) => setForm((f) => ({ ...f, icuBedsAvailable: e.target.value }))}
                            error={errors.icuBedsAvailable}
                            hint="Cardiac, breathing and unconscious cases prefer hospitals with a free ICU bed."
                        />
                    </div>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                        <Button variant="secondary" size="sm" onClick={() => setEditing(false)} disabled={save.isPending}>
                            Cancel
                        </Button>
                        <Button type="submit" size="sm" loading={save.isPending}>
                            Save beds
                        </Button>
                    </div>
                </form>
            ) : (
                <div className="row-between">
                    <dl className="fact-grid" style={{ flex: 1 }}>
                        <div>
                            <dt>ER beds free</dt>
                            <dd style={{ fontSize: "1.2rem" }}>{bedsText(capacity.erBedsAvailable)}</dd>
                        </div>
                        <div>
                            <dt>ICU beds free</dt>
                            <dd style={{ fontSize: "1.2rem" }}>{bedsText(capacity.icuBedsAvailable)}</dd>
                        </div>
                    </dl>
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                            save.reset();
                            setForm(toForm(capacity));
                            setEditing(true);
                        }}
                    >
                        <Pencil size={16} aria-hidden /> Update beds
                    </Button>
                </div>
            )}

            {capacity.updatedAt && <span className="subtle">Updated {formatTime(capacity.updatedAt)}</span>}
            {save.error && Object.keys(errors).length === 0 && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    Couldn&apos;t save: {save.error.message}
                </p>
            )}
        </section>
    );
};
