import { Pill } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatDate } from "../../lib/format";
import {
    Card,
    EmptyState,
    MedicalDisclaimer,
    PageHeader,
    QueryState,
    StatusBadge,
} from "../../components/ui";
import { RequireProfile } from "./PatientComponents";
import { doctorName, usePrescriptions } from "./patientData";

const MedicineTable = ({ medicines }) => {
    const { t } = useTranslation("patient");

    return (
        // inline-size containment stops a wide table from widening the page on
        // phones; it scrolls sideways inside its card instead.
        <div className="table-wrap" style={{ contain: "inline-size" }}>
            <table className="table">
                <caption className="visually-hidden">{t("prescriptions.table.caption")}</caption>
                <thead>
                    <tr>
                        <th scope="col">{t("prescriptions.table.medicine")}</th>
                        <th scope="col">{t("prescriptions.table.dose")}</th>
                        <th scope="col">{t("prescriptions.table.howOften")}</th>
                        <th scope="col">{t("prescriptions.table.howLong")}</th>
                        <th scope="col">{t("prescriptions.table.instructions")}</th>
                    </tr>
                </thead>
                <tbody>
                    {medicines.map((medicine, index) => (
                        <tr key={medicine._id || index}>
                            <td>
                                <strong>{medicine.name}</strong>
                                {medicine.route && <div className="subtle">{medicine.route}</div>}
                            </td>
                            <td>{medicine.dosage || "—"}</td>
                            <td>{medicine.frequency || "—"}</td>
                            <td>{medicine.duration || "—"}</td>
                            <td>{medicine.instructions || "—"}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

const PrescriptionCard = ({ prescription }) => {
    const { t } = useTranslation("patient");

    return (
        <Card>
            <article className="stack">
                <header className="row-between" style={{ alignItems: "flex-start" }}>
                    <div className="stack-sm" style={{ gap: 2 }}>
                        <h2>{prescription.diagnosis || t("prescriptions.fallbackTitle")}</h2>
                        <span className="muted">
                            {doctorName(prescription.doctorId)}
                            {prescription.doctorId?.specialization ? ` (${prescription.doctorId.specialization})` : ""}
                            {prescription.hospitalId?.hospitalName ? ` · ${prescription.hospitalId.hospitalName}` : ""}
                        </span>
                        <span className="subtle">
                            {t("prescriptions.prescribedOn", { date: formatDate(prescription.prescriptionDate) })}
                        </span>
                    </div>
                    <StatusBadge status={prescription.status} />
                </header>

                {prescription.medicines?.length ? (
                    <MedicineTable medicines={prescription.medicines} />
                ) : (
                    <p className="subtle">{t("prescriptions.noMedicines")}</p>
                )}

                {prescription.generalInstructions && (
                    <div className="alert alert-info">
                        <div className="stack-sm">
                            <strong>{t("prescriptions.advice")}</strong>
                            <span>{prescription.generalInstructions}</span>
                        </div>
                    </div>
                )}
            </article>
        </Card>
    );
};

export const PrescriptionsPage = () => {
    const { t } = useTranslation("patient");
    const prescriptions = usePrescriptions();

    return (
        <div className="stack">
            <PageHeader title={t("prescriptions.title")} description={t("prescriptions.description")} />
            <RequireProfile what="prescriptions">
                <QueryState
                    query={prescriptions}
                    empty={
                        <Card>
                            <EmptyState
                                icon={Pill}
                                title={t("prescriptions.empty.title")}
                                description={t("prescriptions.empty.body")}
                            />
                        </Card>
                    }
                >
                    {(items) =>
                        [...items]
                            .sort((a, b) => new Date(b.prescriptionDate) - new Date(a.prescriptionDate))
                            .map((item) => <PrescriptionCard key={item._id} prescription={item} />)
                    }
                </QueryState>
            </RequireProfile>
            <MedicalDisclaimer />
        </div>
    );
};
