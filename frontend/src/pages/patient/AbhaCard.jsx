import { useState } from "react";
import { BadgeCheck, IdCard, KeyRound, PencilLine, Unlink } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { Alert, Badge, Button, Card, Modal, QueryState, Select, TextField } from "../../components/ui";
import { fieldErrors, keys } from "./patientData";

const ABHA_KEY = ["patient", "abha"];

// How a verified ABHA was linked; sentences under `patient:abha.linked`.
const LINKED_VIA = ["ABDM_OTP_AADHAAR", "ABDM_OTP_MOBILE"];

// Fields compared with the profile; labels under `patient:abha.otp.match`.
const MATCH_FIELDS = ["name", "dateOfBirth", "gender"];

const MatchRow = ({ field, value }) => {
    const { t } = useTranslation("patient");

    return (
        <li className="row-between">
            <span>{t(`abha.otp.match.${field}`)}</span>
            {value === true && <Badge tone="success">{t("abha.otp.match.matches")}</Badge>}
            {value === false && <Badge tone="danger">{t("abha.otp.match.different")}</Badge>}
            {value === null && <Badge>{t("abha.otp.match.missing")}</Badge>}
        </li>
    );
};

const useInvalidate = () => {
    const queryClient = useQueryClient();
    return () => {
        queryClient.invalidateQueries({ queryKey: ABHA_KEY });
        queryClient.invalidateQueries({ queryKey: keys.profile });
    };
};

// Three steps: send OTP -> enter OTP -> check details and confirm.
const OtpLinkDialog = ({ onClose }) => {
    const { t } = useTranslation("patient");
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
                    label={t("abha.otp.iHave")}
                    options={[
                        { value: "abha-number", label: t("abha.otp.hasNumber") },
                        { value: "abha-address", label: t("abha.otp.hasAddress") },
                    ]}
                    value={form.loginHint}
                    onChange={set("loginHint")}
                    error={sendErrors.loginHint}
                />
                <TextField
                    label={form.loginHint === "abha-number" ? t("abha.numberLabel") : t("abha.addressLabel")}
                    placeholder={form.loginHint === "abha-number" ? "91-1234-5678-9012" : t("abha.addressPlaceholder")}
                    inputMode={form.loginHint === "abha-number" ? "numeric" : "email"}
                    autoComplete="off"
                    value={form.value}
                    onChange={set("value")}
                    error={sendErrors.value}
                />
                <Select
                    label={t("abha.otp.sendTo")}
                    options={[
                        { value: "aadhaar", label: t("abha.otp.aadhaarMobile") },
                        { value: "abdm", label: t("abha.otp.abhaMobile") },
                    ]}
                    value={form.otpSystem}
                    onChange={set("otpSystem")}
                    error={sendErrors.otpSystem}
                />
                {send.isError && !Object.keys(sendErrors).length && (
                    <Alert tone="danger" title={t("abha.otp.sendFailed")}>{send.error.message}</Alert>
                )}
            </form>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                <Button type="submit" form="abha-otp-form" loading={send.isPending} disabled={!form.value.trim()}>
                    {t("abha.otp.send")}
                </Button>
            </>
        );
    } else if (!verified) {
        body = (
            <form id="abha-verify-form" className="stack" noValidate onSubmit={(e) => { e.preventDefault(); check.mutate(); }}>
                <Alert tone="info" title={t("abha.otp.sent")}>{started.message}</Alert>
                <TextField
                    label={t("abha.otp.enter")}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    error={fieldErrors(check.error).otp}
                />
                {check.isError && !fieldErrors(check.error).otp && (
                    <Alert tone="danger" title={t("abha.otp.verifyFailed")}>{check.error.message}</Alert>
                )}
            </form>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={() => { setStarted(null); setOtp(""); check.reset(); }}>{t("common:actions.back")}</Button>
                <Button type="submit" form="abha-verify-form" loading={check.isPending} disabled={otp.length !== 6}>
                    {t("abha.otp.verify")}
                </Button>
            </>
        );
    } else {
        const { abhaProfile, match, canLink, nameNeedsConfirmation } = verified;
        body = (
            <div className="stack">
                <p>{t("abha.otp.checkDetails")}</p>
                <dl className="stack-sm" style={{ margin: 0 }}>
                    <div><dt className="subtle">{t("abha.numberLabel")}</dt><dd style={{ margin: 0 }}>{abhaProfile.abhaNumber}</dd></div>
                    {abhaProfile.abhaAddress && <div><dt className="subtle">{t("abha.addressLabel")}</dt><dd style={{ margin: 0 }}>{abhaProfile.abhaAddress}</dd></div>}
                    <div><dt className="subtle">{t("abha.otp.name")}</dt><dd style={{ margin: 0 }}>{abhaProfile.name || "—"}</dd></div>
                    <div><dt className="subtle">{t("abha.otp.dob")}</dt><dd style={{ margin: 0 }}>{abhaProfile.dateOfBirthText || "—"}</dd></div>
                </dl>
                <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={t("abha.otp.compareLabel")}>
                    {MATCH_FIELDS.map((field) => <MatchRow key={field} field={field} value={match[field]} />)}
                </ul>
                {!canLink ? (
                    <Alert tone="danger" title={t("abha.otp.cannotLink.title")}>
                        {t("abha.otp.cannotLink.body")}
                    </Alert>
                ) : (
                    <>
                        {nameNeedsConfirmation && (
                            <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                                <input type="checkbox" checked={nameOk} onChange={(e) => setNameOk(e.target.checked)} style={{ marginTop: 4 }} />
                                <span>{t("abha.otp.nameDifferent")}</span>
                            </label>
                        )}
                        <label className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                            <input type="checkbox" checked={isMine} onChange={(e) => setIsMine(e.target.checked)} style={{ marginTop: 4 }} />
                            <span>{t("abha.otp.isMine")}</span>
                        </label>
                    </>
                )}
                {link.isError && <Alert tone="danger" title={t("abha.otp.linkFailed")}>{link.error.message}</Alert>}
            </div>
        );
        footer = (
            <>
                <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                {canLink && (
                    <Button
                        loading={link.isPending}
                        disabled={!isMine || (nameNeedsConfirmation && !nameOk)}
                        onClick={() => link.mutate()}
                    >
                        {t("abha.otp.link")}
                    </Button>
                )}
            </>
        );
    }

    return (
        <Modal title={t("abha.otp.title")} onClose={onClose} footer={footer}>
            {body}
        </Modal>
    );
};

const ManualDialog = ({ current, onClose }) => {
    const { t } = useTranslation("patient");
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
            title={t("abha.manual.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button type="submit" form="abha-manual-form" loading={save.isPending}>{t("abha.manual.save")}</Button>
                </>
            }
        >
            <form id="abha-manual-form" className="stack" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
                <Alert tone="warning" title={t("abha.manual.warningTitle")}>
                    {t("abha.manual.warningBody")}
                </Alert>
                <TextField
                    label={t("abha.numberLabel")}
                    placeholder="91-1234-5678-9012"
                    inputMode="numeric"
                    autoComplete="off"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    error={errors.number}
                />
                <TextField
                    label={t("abha.manual.addressOptional")}
                    placeholder={t("abha.addressPlaceholder")}
                    autoComplete="off"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    error={errors.address}
                />
                {save.isError && !Object.keys(errors).length && (
                    <Alert tone="danger" title={t("abha.manual.saveFailed")}>{save.error.message}</Alert>
                )}
            </form>
        </Modal>
    );
};

// "ABHA (Health ID)" on the patient's profile page.
export const AbhaCard = () => {
    const { t } = useTranslation("patient");
    const invalidate = useInvalidate();
    const status = useQuery({ queryKey: ABHA_KEY, queryFn: () => api("/abdm/status") });
    const [dialog, setDialog] = useState(null);
    const unlink = useMutation({
        mutationFn: () => api("/abdm/abha", { method: "DELETE" }),
        onSuccess: invalidate,
    });

    return (
        <Card title={<span className="row"><IdCard size={18} aria-hidden /> {t("abha.title")}</span>}>
            <QueryState query={status} isEmpty={() => false}>
                {({ configured, abha }) => {
                    const hasAbha = Boolean(abha.number || abha.address);

                    return (
                        <div className="stack">
                            <p className="muted">{t("abha.intro")}</p>

                            {hasAbha && (
                                <div className="card card-tight stack-sm">
                                    <div className="row-between">
                                        <strong>{abha.number || abha.address}</strong>
                                        {abha.verified ? (
                                            <Badge tone="success"><BadgeCheck size={14} aria-hidden /> {t("abha.verified")}</Badge>
                                        ) : (
                                            <Badge tone="warning">{t("abha.unverified")}</Badge>
                                        )}
                                    </div>
                                    {abha.number && abha.address && <span className="subtle">{abha.address}</span>}
                                    <span className="subtle">
                                        {abha.verified
                                            ? t(`abha.linked.${LINKED_VIA.includes(abha.linkedVia) ? abha.linkedVia : "default"}`, {
                                                date: formatDate(abha.verifiedAt),
                                            })
                                            : t("abha.unverifiedNote")}
                                    </span>
                                </div>
                            )}

                            {!abha.verified && !configured && (
                                <Alert tone="info" title={t("abha.comingSoon.title")}>
                                    {t("abha.comingSoon.body")}
                                </Alert>
                            )}

                            {unlink.isError && <Alert tone="danger" title={t("abha.removeFailed")}>{unlink.error.message}</Alert>}

                            <div className="row">
                                {!abha.verified && configured && (
                                    <Button onClick={() => setDialog("otp")}>
                                        <KeyRound size={16} aria-hidden /> {t("abha.verifyOtp")}
                                    </Button>
                                )}
                                {!abha.verified && (
                                    <Button variant="secondary" onClick={() => setDialog("manual")}>
                                        <PencilLine size={16} aria-hidden /> {hasAbha ? t("common:actions.edit") : t("abha.enterManually")}
                                    </Button>
                                )}
                                {hasAbha && (
                                    <Button variant="ghost" loading={unlink.isPending} onClick={() => unlink.mutate()}>
                                        <Unlink size={16} aria-hidden /> {abha.verified ? t("abha.unlink") : t("common:actions.remove")}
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
