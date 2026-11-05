import { useEffect, useId, useRef, useState } from "react";
import { Lock, MessageSquare, Send } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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
                            aria-label={`Messages with ${otherName}`}
                            tabIndex={0}
                        >
                            {data.items.length === 0 ? (
                                <EmptyState
                                    icon={MessageSquare}
                                    title="No messages yet"
                                    description={`Questions for ${otherName} about this appointment go here.`}
                                />
                            ) : (
                                <ul>
                                    {data.items.map((message) => {
                                        const mine = message.senderRole === data.role;
                                        return (
                                            <li key={message._id} className={`consult-bubble ${mine ? "is-mine" : ""}`}>
                                                <span className="visually-hidden">{mine ? "You" : otherName}: </span>
                                                <p>{message.body}</p>
                                                <span className="subtle">
                                                    {mine ? "You" : otherName} · {formatDateTime(message.createdAt)}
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
                                    Message to {otherName}
                                </label>
                                <textarea
                                    id={inputId}
                                    className="textarea"
                                    rows={2}
                                    maxLength={MESSAGE_MAX_LENGTH}
                                    placeholder={`Message ${otherName}…`}
                                    value={text}
                                    onChange={(event) => setText(event.target.value)}
                                    onKeyDown={onKeyDown}
                                    aria-invalid={fieldError ? true : undefined}
                                    aria-describedby={`${inputId}-hint`}
                                    style={{ minHeight: 64 }}
                                />
                                <div className="row-between">
                                    <span id={`${inputId}-hint`} className="subtle">
                                        {text.length}/{MESSAGE_MAX_LENGTH} · Saved to your medical record, can't be edited
                                    </span>
                                    <Button type="submit" size="sm" loading={send.isPending} disabled={!text.trim()}>
                                        <Send size={16} aria-hidden /> Send
                                    </Button>
                                </div>
                                {send.error && (
                                    <Alert tone="danger">{fieldError || send.error.message}</Alert>
                                )}
                            </form>
                        ) : (
                            <Alert tone="info" icon={Lock}>
                                {data.reason || "Messaging is closed for this appointment."}
                            </Alert>
                        )}
                        {data.canSend && data.closesAt && (
                            <span className="subtle">Open until {formatDateTime(data.closesAt)}.</span>
                        )}
                    </>
                )}
            </QueryState>
            <p className="subtle">Not for emergencies. In an emergency, call 108 or 112.</p>
        </div>
    );
};
