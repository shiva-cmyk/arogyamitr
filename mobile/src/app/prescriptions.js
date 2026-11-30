import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { endpoints } from "../api";
import { Card, Empty, ErrorState, Loading, Muted, Screen } from "../components/ui";
import { doctorName, formatDate, statusLabel } from "../lib/format";
import { useApiData } from "../lib/useApiData";
import { colors, radius, space } from "../theme";

const Medicine = ({ medicine }) => (
    <View
        style={styles.medicine}
        accessible
        accessibilityLabel={[medicine.name, medicine.dosage, medicine.frequency, medicine.duration, medicine.instructions].filter(Boolean).join(", ")}
    >
        <Text style={styles.medName}>{medicine.name}</Text>
        <Text style={styles.medLine}>
            {[medicine.dosage, medicine.frequency, medicine.duration].filter(Boolean).join(" · ")}
        </Text>
        {medicine.instructions ? <Muted style={{ fontSize: 14 }}>{medicine.instructions}</Muted> : null}
    </View>
);

export default function Prescriptions() {
    const { t } = useTranslation("care");
    const prescriptions = useApiData(endpoints.prescriptions);
    const list = prescriptions.data || [];

    return (
        <Screen refreshing={prescriptions.refreshing} onRefresh={prescriptions.refresh}>
            {prescriptions.loading ? <Loading /> : null}
            {prescriptions.error ? <ErrorState error={prescriptions.error} onRetry={prescriptions.refresh} /> : null}
            {!prescriptions.loading && list.length === 0 ? <Empty>{t("prescriptions.none")}</Empty> : null}

            {list.map((item) => (
                <Card key={item._id} title={item.diagnosis || t("prescriptions.fallbackTitle")}>
                    <Muted>
                        {item.status && item.status !== "ACTIVE"
                            ? t("prescriptions.metaWithStatus", {
                                  doctor: doctorName(item.doctorId),
                                  date: formatDate(item.prescriptionDate),
                                  status: statusLabel(item.status),
                              })
                            : t("prescriptions.meta", { doctor: doctorName(item.doctorId), date: formatDate(item.prescriptionDate) })}
                    </Muted>
                    {item.hospitalId?.hospitalName ? <Muted>{item.hospitalId.hospitalName}</Muted> : null}
                    {(item.medicines || []).map((medicine, index) => (
                        <Medicine key={`${medicine.name}-${index}`} medicine={medicine} />
                    ))}
                    {item.generalInstructions ? <Text style={styles.instructions}>{item.generalInstructions}</Text> : null}
                </Card>
            ))}
        </Screen>
    );
}

const styles = StyleSheet.create({
    medicine: { backgroundColor: colors.background, borderRadius: radius.sm, padding: space.md, gap: 2 },
    medName: { fontSize: 16, fontWeight: "700", color: colors.text },
    medLine: { fontSize: 15, color: colors.text },
    instructions: { fontSize: 15, color: colors.text },
});
