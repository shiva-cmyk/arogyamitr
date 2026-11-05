import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { endpoints } from "../api";
import { Card, Empty, ErrorState, Loading, Muted, Screen } from "../components/ui";
import { doctorName, formatDateTime, statusLabel } from "../lib/format";
import { useApiData } from "../lib/useApiData";
import { colors, space, toneColors } from "../theme";

const STATUS_TONE = {
    CONFIRMED: "success",
    PENDING: "warning",
    COMPLETED: "info",
    CANCELLED: "danger",
    REJECTED: "danger",
};

const Appointment = ({ item }) => {
    const { t } = useTranslation("care");
    const tone = toneColors[STATUS_TONE[item.status] || "info"];
    return (
        <Card>
            <View style={styles.header}>
                <Text style={styles.doctor}>{doctorName(item.doctorId)}</Text>
                <Text style={[styles.badge, { backgroundColor: tone.bg, color: tone.fg }]}>{statusLabel(item.status)}</Text>
            </View>
            {item.doctorId?.specialization ? <Muted>{item.doctorId.specialization}</Muted> : null}
            <Text style={styles.when}>{formatDateTime(item.appointmentDate)}</Text>
            {item.hospitalId?.hospitalName ? <Muted>{item.hospitalId.hospitalName}</Muted> : null}
            {item.reason ? <Muted>{t("appointments.reason", { reason: item.reason })}</Muted> : null}
            {item.cancellationReason ? <Muted>{t("appointments.note", { note: item.cancellationReason })}</Muted> : null}
        </Card>
    );
};

export default function Appointments() {
    const { t } = useTranslation("care");
    const appointments = useApiData(endpoints.appointments);
    const list = appointments.data || [];
    const now = Date.now();
    const upcoming = list.filter((a) => new Date(a.appointmentDate) >= now && ["PENDING", "CONFIRMED"].includes(a.status));
    const past = list.filter((a) => !upcoming.includes(a)).reverse();

    return (
        <Screen refreshing={appointments.refreshing} onRefresh={appointments.refresh}>
            <Muted>{t("appointments.websiteNote")}</Muted>
            {appointments.loading ? <Loading /> : null}
            {appointments.error ? <ErrorState error={appointments.error} onRetry={appointments.refresh} /> : null}

            <Text style={styles.section} accessibilityRole="header">
                {t("appointments.upcoming")}
            </Text>
            {upcoming.length ? upcoming.map((item) => <Appointment key={item._id} item={item} />) : <Empty>{t("appointments.noUpcoming")}</Empty>}

            <Text style={styles.section} accessibilityRole="header">
                {t("appointments.past")}
            </Text>
            {past.length ? past.map((item) => <Appointment key={item._id} item={item} />) : <Empty>{t("appointments.noPast")}</Empty>}
        </Screen>
    );
}

const styles = StyleSheet.create({
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
    doctor: { fontSize: 17, fontWeight: "700", color: colors.text, flexShrink: 1 },
    badge: { fontSize: 13, fontWeight: "700", paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
    when: { fontSize: 16, color: colors.text },
    section: { fontSize: 18, fontWeight: "800", color: colors.text },
});
