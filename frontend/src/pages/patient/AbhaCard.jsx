import { useState } from "react";
import { BadgeCheck, IdCard, KeyRound, PencilLine, Unlink } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { Alert, Badge, Button, Card, Modal, QueryState, Select, TextField } from "../../components/ui";
import { fieldErrors, keys } from "./patientData";

const ABHA_KEY = ["patient", "abha"];

const LINKED_VIA = {
    ABDM_OTP_AADHAAR: "verified with an Aadhaar OTP",
    ABDM_OTP_MOBILE: "verified with a mobile OTP",
};

const MATCH_LABELS = { name: "Name", dateOfBirth: "Date of birth", gender: "Gender" };

const MatchRow = ({ field, value }) => (
    <li className="row-between">
        <span>{MATCH_LABELS[field]}</span>
        {value === true && <Badge tone="success">Matches</Badge>}
        {value === false && <Badge tone="danger">Different</Badge>}
        {value === null && <Badge>Not in your profile</Badge>}
    </li>
);

const useInvalidate = () => {
    const queryClient = useQueryClient();
    return () => {
        queryClient.invalidateQueries({ queryKey: ABHA_KEY });
        queryClient.invalidateQueries({ queryKey: keys.profile });
    };
};

// Three steps: send OTP -> enter OTP -> check details and confirm.
const OtpLinkDialog = ({ onClose }) => {
    const invalidate = useInvalidate();
    const [form, setForm] = useState({ loginHint: "abha-number", otpSystem: "aadhaar", value: "" });
    const [otp, setOtp] = useState("");
    const [started, setStarted] = useState(null);
    const [verified, setVerified] = useState(null);
    const [isMine, setIsMine] = useState(false);
    const [nameOk, setNameOk] = useState(false);

    const send = useMutation({
        mutationFn: () => api("/abdm/abha/otp", { method: "POST", body: form }),
        onSuccess: setStarted,
    });
    const check = useMutation({
        mutationFn: () => api("/abdm/abha/verify", { method: "POST", body: { sessionId: started.sessionId, otp } }),
        onSuccess: setVerified,
    });
    const link = useMutation({
        mutationFn: () =>
            api("/abdm/abha/confirm", {
                method: "POST",
                body: { sessionId: verified.sessionId, confirm: true, acceptNameMismatch: nameOk },
            }),
        onSuccess: () => {
            invalidate();
            onClose();
        },
    });

    const sendErrors = fieldErrors(send.error);
    const set = (field) => (e) => setForm((current) => ({ ...current, [field]: e.target.value }));

    let body;
    let footer;

    if (!started) {
        body = (
            <form id="abha-otp-form" className="stack" noValidate onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
                <Select
                    label="I have my"
                    options={[
                        { value: "abha-number", label: "ABHA number (14 digits)" },
                        { value: "abha-address", label: "ABHA address (name@abdm)" },
                    ]}
                    value={form.loginHint}
                    onChange={set("loginHint")}
                    error={sendErrors.loginHint}
                />
                <TextField
                    label={form.loginHint === "abha-number" ? "ABHA number" : "ABHA address"}
                    placeholder={form.loginHint === "abha-number" ? "91-1234-5678-9012" : "yourname@abdm"}
                    inputMode={form.loginHint === "abha-number" ? "numeric" : "email"}
                    autoComplete="off"
                    value={form.value}
                    onChange={set("value")}
                    error={sendErrors.value}
                />
                <Select
                    label="Send the OTP to"
                    options={[
                        { value: "aadhaar", label: "Mobile linked to my Aadhaar" },
                        { value: "abdm", label: "Mobile registered with my ABHA" },
                    ]}
                    value={form.otpSystem}
                    onChange={set("otpSystem")}
                    error={sendErrors.otpSystem}
                />
                {send.isError && !Object.keys(sendErrors).length && (
                    <Alert tone="danger" title="Couldn't send the OTP">{send.error.message}</Alert>
                )}
            </form>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={onClose}>Cancel</Button>
                <Button type="submit" form="abha-otp-form" loading={send.isPending} disabled={!form.value.trim()}>
                    Send OTP
                </Button>
            </>
        );
    } else if (!verified) {
        body = (
            <form id="abha-verify-form" className="stack" noValidate onSubmit={(e) => { e.preventDefault(); check.mutate(); }}>
                <Alert tone="info" title="OTP sent">{started.message}</Alert>
                <TextField
                    label="Enter the 6-digit OTP"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    error={fieldErrors(check.error).otp}
                />
                {check.isError && !fieldErrors(check.error).otp && (
                    <Alert tone="danger" title="Couldn't verify">{check.error.message}</Alert>
                )}
            </form>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={() => { setStarted(null); setOtp(""); check.reset(); }}>Back</Button>
                <Button type="submit" form="abha-verify-form" loading={check.isPending} disabled={otp.length !== 6}>
                    Verify
                </Button>
            </>
        );
    } else {
        const { abhaProfile, match, canLink, nameNeedsConfirmation } = verified;
        body = (
            <div className="stack">
                <p>Check that these are your details from ABDM before linking.</p>
                <dl className="stack-sm" style={{ margin: 0 }}>
                    <div><dt className="subtle">ABHA number</dt><dd style={{ margin: 0 }}>{abhaProfile.abhaNumber}</dd></div>
                    {abhaProfile.abhaAddress && <div><dt className="subtle">ABHA address</dt><dd style={{ margin: 0 }}>{abhaProfile.abhaAddress}</dd></div>}
                    <div><dt className="subtle">Name</dt><dd style={{ margin: 0 }}>{abhaProfile.name || "—"}</dd></div>
                    <div><dt className="subtle">Date of birth</dt><dd style={{ margin: 0 }}>{abhaProfile.dateOfBirthText || "—"}</dd></div>
                </dl>
                <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Comparison with your profile">
                    {Object.keys(MATCH_LABELS).map((field) => <MatchRow key={field} field={field} value={match[field]} />)}
                </ul>
                {!canLink ? (
                    <Alert tone="danger" title="This ABHA can't be linked">
                        The date of birth or gender doesn't match your profile. If your profile is wrong,
                        correct it and try again. Otherwise, this may not be your ABHA.
                    </Alert>
                ) : (
                    <>
                        {nameNeedsConfirmation && (
                            <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                                <input type="checkbox" checked={nameOk} onChange={(e) => setNameOk(e.target.checked)} style={{ marginTop: 4 }} />
                                <span>The name is spelled differently, but this is me.</span>
                            </label>
                        )}
                        <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <input type="checkbox" checked={isMine} onChange={(e) => setIsMine(e.target.checked)} style={{ marginTop: 4 }} />
                            <span>This is my ABHA. Link it to my Arogya Mitra account.</span>
                        </label>
                    </>
                )}
                {link.isError && <Alert tone="danger" title="Couldn't link">{link.error.message}</Alert>}
            </div>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={onClose}>Cancel</Button>
                {canLink && (
                    <Button
                        loading={link.isPending}
                        disabled={!isMine || (nameNeedsConfirmation && !nameOk)}
                        onClick={() => link.mutate()}
                    >
                        Link ABHA
                    </Button>
                )}
            </>
        );
    }

    return (
        <Modal title="Verify your ABHA with OTP" onClose={onClose} footer={footer}>
            {body}
        </Modal>
    );
};

const ManualDialog = ({ current, onClose }) => {
    const invalidate = useInvalidate();
    const [number, setNumber] = useState(current?.number || "");
    const [address, setAddress] = useState(current?.address || "");
    const save = useMutation({
        mutationFn: () =>
            api("/abdm/abha/manual", {
                method: "PUT",
                body: { number: number.trim() || undefined, address: address.trim() || undefined },
            }),
        onSuccess: () => {
            invalidate();
            onClose();
        },
    });
    const errors = fieldErrors(save.error);

    return (
        <Modal
            title="Enter your ABHA"
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="abha-manual-form" loading={save.isPending}>Save as unverified</Button>
                </>
            }
        >
            <form id="abha-manual-form" className="stack" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
                <Alert tone="warning" title="This will be marked unverified">
                    We can't check a typed ABHA. It is shown to you only, and is not shared with
                    doctors or included in exports until you verify it with an OTP.
                </Alert>
                <TextField
                    label="ABHA number"
                    placeholder="91-1234-5678-9012"
                    inputMode="numeric"
                    autoComplete="off"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    error={errors.number}
                />
                <TextField
                    label="ABHA address (optional)"
                    placeholder="yourname@abdm"
                    autoComplete="off"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    error={errors.address}
                />
                {save.isError && !Object.keys(errors).length && (
                    <Alert tone="danger" title="Couldn't save">{save.error.message}</Alert>
                )}
            </form>
        </Modal>
    );
};

// "ABHA (Health ID)" on the patient's profile page.
export const AbhaCard = () => {
    const invalidate = useInvalidate();
    const status = useQuery({ queryKey: ABHA_KEY, queryFn: () => api("/abdm/status") });
    const [dialog, setDialog] = useState(null);
    const unlink = useMutation({
        mutationFn: () => api("/abdm/abha", { method: "DELETE" }),
        onSuccess: invalidate,
    });

    return (
        <Card title={<span className="row"><IdCard size={18} aria-hidden /> ABHA (Health ID)</span>}>
            <QueryState query={status} isEmpty={() => false}>
                {({ configured, abha }) => {
                    const hasAbha = Boolean(abha.number || abha.address);

                    return (
                        <div className="stack">
                            <p className="muted">
                                Your Ayushman Bharat Health Account (ABHA) lets hospitals and apps across
                                India share your records with your consent.
                            </p>

                            {hasAbha && (
                                <div className="card card-tight stack-sm">
                                    <div className="row-between">
                                        <strong>{abha.number || abha.address}</strong>
                                        {abha.verified ? (
                                            <Badge tone="success"><BadgeCheck size={14} aria-hidden /> Verified</Badge>
                                        ) : (
                                            <Badge tone="warning">Unverified</Badge>
                                        )}
                                    </div>
                                    {abha.number && abha.address && <span className="subtle">{abha.address}</span>}
                                    <span className="subtle">
                                        {abha.verified
                                            ? `Linked ${formatDate(abha.verifiedAt)}, ${LINKED_VIA[abha.linkedVia] || "verified with ABDM"}.`
                                            : "Entered by you and not checked with ABDM. Not shared or exported until verified."}
                                    </span>
                                </div>
                            )}

                            {!abha.verified && !configured && (
                                <Alert tone="info" title="OTP verification coming soon">
                                    Linking directly with ABDM isn't switched on yet. You can enter your
                                    ABHA now; it will be marked unverified.
                                </Alert>
                            )}

                            {unlink.isError && <Alert tone="danger" title="Couldn't remove">{unlink.error.message}</Alert>}

                            <div className="row">
                                {!abha.verified && configured && (
                                    <Button onClick={() => setDialog("otp")}>
                                        <KeyRound size={16} aria-hidden /> Verify with OTP
                                    </Button>
                                )}
                                {!abha.verified && (
                                    <Button variant="secondary" onClick={() => setDialog("manual")}>
                                        <PencilLine size={16} aria-hidden /> {hasAbha ? "Edit" : "Enter manually (unverified)"}
                                    </Button>
                                )}
                                {hasAbha && (
                                    <Button variant="ghost" loading={unlink.isPending} onClick={() => unlink.mutate()}>
                                        <Unlink size={16} aria-hidden /> {abha.verified ? "Unlink" : "Remove"}
                                    </Button>
                                )}
                            </div>

                            {dialog === "otp" && <OtpLinkDialog onClose={() => setDialog(null)} />}
                            {dialog === "manual" && <ManualDialog current={abha} onClose={() => setDialog(null)} />}
                        </div>
                    );
                }}
            </QueryState>
        </Card>
    );
};
