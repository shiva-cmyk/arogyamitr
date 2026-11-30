import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { endpoints } from "../../api";
import { Button, Empty, ErrorState, Loading, Screen } from "../../components/ui";
import { formatRelative } from "../../lib/format";
import { useApiData } from "../../lib/useApiData";
import { routeForNotification } from "../../push/push";
import { useSocketEvent } from "../../realtime/socket";
import { colors, radius, space, toneColors } from "../../theme";

// Notification titles and bodies come from the server as stored.
const itemLabelKey = (unread, urgent) => {
    if (unread && urgent) return "inbox.itemUnreadUrgent";
    if (unread) return "inbox.itemUnread";
    if (urgent) return "inbox.itemUrgent";
    return "inbox.item";
};

export default function Inbox() {
    const { t } = useTranslation("care");
    const inbox = useApiData(() => endpoints.notifications(1));
    const items = inbox.data?.items || [];
    const unread = inbox.data?.unreadCount || 0;

    // New notifications arrive live on the user's socket room.
    useSocketEvent("notification", (notification) =>
        inbox.setData((data) => ({
            items: [notification, ...(data?.items || []).filter((n) => n._id !== notification._id)],
            unreadCount: (data?.unreadCount || 0) + 1,
        }))
    );

    const open = async (item) => {
        if (!item.readAt) {
            inbox.setData((data) => ({
                items: data.items.map((n) => (n._id === item._id ? { ...n, readAt: new Date().toISOString() } : n)),
                unreadCount: Math.max(0, data.unreadCount - 1),
            }));
            endpoints.markNotificationRead(item._id).catch(() => {});
        }
        const target = routeForNotification(item.data || {});
        if (target !== "/inbox") router.push(target);
    };

    const markAll = async () => {
        await endpoints.markAllNotificationsRead().catch(() => {});
        inbox.refresh();
    };

    return (
        <Screen refreshing={inbox.refreshing} onRefresh={inbox.refresh}>
            {unread > 0 ? (
                <Button title={t("inbox.markAll", { count: unread })} variant="secondary" onPress={markAll} />
            ) : null}
            {inbox.loading ? <Loading /> : null}
            {inbox.error ? <ErrorState error={inbox.error} onRetry={inbox.refresh} /> : null}
            {!inbox.loading && items.length === 0 ? <Empty>{t("inbox.empty")}</Empty> : null}

            {items.map((item) => {
                const urgent = item.priority === "CRITICAL";
                return (
                    <Pressable
                        key={item._id}
                        onPress={() => open(item)}
                        accessibilityRole="button"
                        accessibilityLabel={t(itemLabelKey(!item.readAt, urgent), {
                            title: item.title,
                            body: item.body || "",
                            time: formatRelative(item.createdAt),
                        })}
                        style={({ pressed }) => [
                            styles.item,
                            !item.readAt && styles.unread,
                            urgent && { borderLeftColor: toneColors.danger.fg },
                            pressed && { opacity: 0.85 },
                        ]}
                    >
                        <View style={{ flex: 1, gap: 2 }}>
                            <Text style={[styles.title, !item.readAt && { fontWeight: "800" }]}>{item.title}</Text>
                            {item.body ? <Text style={styles.body}>{item.body}</Text> : null}
                            <Text style={styles.time}>{formatRelative(item.createdAt)}</Text>
                        </View>
                    </Pressable>
                );
            })}
        </Screen>
    );
}

const styles = StyleSheet.create({
    item: {
        minHeight: 56,
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: space.md,
        borderLeftWidth: 4,
        borderLeftColor: colors.border,
        flexDirection: "row",
    },
    unread: { borderLeftColor: colors.brand },
    title: { fontSize: 16, color: colors.text, fontWeight: "600" },
    body: { fontSize: 15, color: colors.muted },
    time: { fontSize: 13, color: colors.subtle },
});
