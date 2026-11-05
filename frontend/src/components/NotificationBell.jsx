import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../lib/api";
import { formatRelative } from "../lib/format";
import { useSocketEvent } from "../lib/useSocketEvent";
import { Button, EmptyState, Spinner } from "./ui";

const PRIORITY_STYLE = {
    CRITICAL: { borderLeft: "4px solid var(--danger-600)" },
    HIGH: { borderLeft: "4px solid var(--warning-600)" },
};

// Titles and bodies arrive already in the user's preferred language (the
// server renders them per recipient), so they are shown as received.
export const NotificationBell = () => {
    const { t } = useTranslation("common");
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);
    const containerRef = useRef(null);

    const notifications = useQuery({
        queryKey: ["notifications"],
        queryFn: () => api("/notifications?limit=20"),
        refetchInterval: 60000,
    });

    // New notifications arrive over the socket; refresh the list and any
    // screens that depend on the same data.
    useSocketEvent("notification", (notification) => {
        queryClient.invalidateQueries({ queryKey: ["notifications"] });

        if (notification.priority === "CRITICAL" && "Notification" in window
            && window.Notification.permission === "granted") {
            new window.Notification(notification.title, { body: notification.body || "" });
        }
    });

    const markAll = useMutation({
        mutationFn: () => api("/notifications/read-all", { method: "PUT" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    });

    const markOne = useMutation({
        mutationFn: (id) => api(`/notifications/${id}/read`, { method: "PUT" }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    });

    useEffect(() => {
        if (!open) return undefined;

        const close = (event) => {
            if (!containerRef.current?.contains(event.target)) setOpen(false);
        };
        const onKey = (event) => event.key === "Escape" && setOpen(false);

        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    const unread = notifications.data?.unreadCount || 0;

    return (
        <div ref={containerRef} style={{ position: "relative" }}>
            <Button
                variant="ghost"
                size="sm"
                aria-label={
                    unread
                        ? t("notifications.buttonLabelUnread", { count: unread })
                        : t("notifications.buttonLabel")
                }
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
            >
                <Bell size={20} />
                {unread > 0 && <span className="badge badge-danger">{unread > 99 ? "99+" : unread}</span>}
            </Button>

            {open && (
                <div className="dropdown" role="region" aria-label={t("notifications.title")}>
                    <div className="row-between" style={{ padding: "var(--space-3) var(--space-4)", borderBottom: "1px solid var(--border)" }}>
                        <strong>{t("notifications.title")}</strong>
                        {unread > 0 && (
                            <Button variant="ghost" size="sm" onClick={() => markAll.mutate()}>
                                {t("notifications.markAllRead")}
                            </Button>
                        )}
                    </div>

                    {notifications.isPending && <Spinner />}

                    {notifications.data?.items.length === 0 && (
                        <EmptyState icon={Bell} title={t("notifications.allCaughtUp")} />
                    )}

                    {notifications.data?.items.map((item) => (
                        <button
                            key={item._id}
                            type="button"
                            onClick={() => !item.readAt && markOne.mutate(item._id)}
                            style={{
                                display: "block",
                                width: "100%",
                                textAlign: "left",
                                padding: "var(--space-3) var(--space-4)",
                                border: 0,
                                borderBottom: "1px solid var(--border)",
                                background: item.readAt ? "transparent" : "var(--brand-50)",
                                font: "inherit",
                                color: "var(--text)",
                                cursor: "pointer",
                                ...PRIORITY_STYLE[item.priority],
                            }}
                        >
                            <div style={{ fontWeight: item.readAt ? 500 : 700 }}>{item.title}</div>
                            {item.body && <div className="subtle">{item.body}</div>}
                            <div className="subtle">{formatRelative(item.createdAt)}</div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};
