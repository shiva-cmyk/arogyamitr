import { useEffect, useId, useRef, useState } from "react";
import { Lock, MessageSquare, Send } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { useSocketEvent } from "../../lib/useSocketEvent";
import { Alert, Button, EmptyState, QueryState } from "../ui";
import { MESSAGE_MAX_LENGTH, messagesKey } from "./consultUtils";
import "./consult.css";

const appendUnique = (data, message) => {
    if (!data || data.items.some((item) => item._id === message._id)) return data;
    return { ...data, items: [...data.items, message] };
};

// Secure, per-appointment messages between the patient and the doctor.
// Messages are part of the medical record: they can't be edited or deleted.
export const MessagesPanel = ({ appointmentId, otherName, compact }) => {
    const { t } = useTranslation("consult");
    const queryClient = useQueryClient();
    const [text, setText] = useState("");
    const listRef = useRef(null);
    const inputId = useId();
    const key = messagesKey(appointmentId);

    const thread = useQuery({
        queryKey: key,
        queryFn: () => api(`/appointments/${appointmentId}/messages?limit=100`),
    });

    useSocketEvent("message:new", (message) => {
        if (String(message.appointmentId) !== String(appointmentId)) return;
        queryClient.setQueryData(key, (data) => appendUnique(data, message));
    });

    const send = useMutation({
        mutationFn: (body) =>
            api(`/appointments/${appointmentId}/messages`, { method: "POST", body: { body } }),
        onSuccess: (message) => {
            setText("");
            queryClient.setQueryData(key, (data) => appendUnique(data, message));
        },
    });

    const count = thread.data?.items.length || 0;

    // Keep the newest message in view.
    useEffect(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
    }, [count]);

    const submit = (event) => {
        event.preventDefault();
        const body = text.trim();
        if (!body || send.isPending) return;
        send.mutate(body);
    };

    const onKeyDown = (event) => {
        // Enter sends, Shift+Enter adds a line (the usual chat convention).
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            submit(event);
        }
    };

    const fieldError = send.error?.errors?.body;

    return (
        <div className="stack-sm consult-messages">
            <QueryState query={thread}>
                {(data) => (
                    <>
                        <div
                            ref={listRef}
                            className={`consult-thread ${compact ? "consult-thread-compact" : ""}`}
                            role="log"
                            aria-live="polite"
                            aria-label={t("messages.withName", { name: otherName })}
                            tabIndex={0}
                        >
                            {data.items.length === 0 ? (
                                <EmptyState
                                    icon={MessageSquare}
                                    title={t("messages.emptyTitle")}
                                    description={t("messages.emptyDescription", { name: otherName })}
                                />
                            ) : (
                                <ul>
                                    {data.items.map((message) => {
                                        const mine = message.senderRole === data.role;
                                        const sender = mine ? t("messages.you") : otherName;
                                        return (
                                            <li key={message._id} className={`consult-bubble ${mine ? "is-mine" : ""}`}>
                                                <span className="visually-hidden">
                                                    {t("messages.senderPrefix", { sender })}{" "}
                                                </span>
                                                <p>{message.body}</p>
                                                <span className="subtle">
                                                    {t("messages.meta", {
                                                        sender,
                                                        date: formatDateTime(message.createdAt),
                                                    })}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>

                        {data.canSend ? (
                            <form className="stack-sm" onSubmit={submit}>
                                <label htmlFor={inputId} className="visually-hidden">
                                    {t("messages.inputLabel", { name: otherName })}
                                </label>
                                <textarea
                                    id={inputId}
                                    className="textarea"
                                    rows={2}
                                    maxLength={MESSAGE_MAX_LENGTH}
                                    placeholder={t("messages.placeholder", { name: otherName })}
                                    value={text}
                                    onChange={(event) => setText(event.target.value)}
                                    onKeyDown={onKeyDown}
                                    aria-invalid={fieldError ? true : undefined}
                                    aria-describedby={`${inputId}-hint`}
                                    style={{ minHeight: 64 }}
                                />
                                <div className="row-between">
                                    <span id={`${inputId}-hint`} className="subtle">
                                        {t("messages.hint", { used: text.length, max: MESSAGE_MAX_LENGTH })}
                                    </span>
                                    <Button type="submit" size="sm" loading={send.isPending} disabled={!text.trim()}>
                                        <Send size={16} aria-hidden /> {t("common:actions.send")}
                                    </Button>
                                </div>
                                {send.error && (
                                    <Alert tone="danger">{fieldError || send.error.message}</Alert>
                                )}
                            </form>
                        ) : (
                            <Alert tone="info" icon={Lock}>
                                {data.reason || t("messages.closed")}
                            </Alert>
                        )}
                        {data.canSend && data.closesAt && (
                            <span className="subtle">{t("messages.openUntil", { date: formatDateTime(data.closesAt) })}</span>
                        )}
                    </>
                )}
            </QueryState>
            <p className="subtle">{t("notForEmergencies")}</p>
        </div>
    );
};
