import { Pill } from "lucide-react";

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

const MedicineTable = ({ medicines }) => (
    // inline-size containment stops a wide table from widening the page on
    // phones; it scrolls sideways inside its card instead.
    <div className="table-wrap" style={{ contain: "inline-size" }}>
        <table className="table">
            <caption className="visually-hidden">Medicines</caption>
            <thead>
                <tr>
                    <th scope="col">Medicine</th>
                    <th scope="col">Dose</th>
                    <th scope="col">How often</th>
                    <th scope="col">For how long</th>
                    <th scope="col">Instructions</th>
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

const PrescriptionCard = ({ prescription }) => (
    <Card>
        <article className="stack">
            <header className="row-between" style={{ alignItems: "flex-start" }}>
                <div className="stack-sm" style={{ gap: 2 }}>
                    <h2>{prescription.diagnosis || "Prescription"}</h2>
                    <span className="muted">
                        {doctorName(prescription.doctorId)}
                        {prescription.doctorId?.specialization ? ` (${prescription.doctorId.specialization})` : ""}
                        {prescription.hospitalId?.hospitalName ? ` · ${prescription.hospitalId.hospitalName}` : ""}
                    </span>
                    <span className="subtle">Prescribed on {formatDate(prescription.prescriptionDate)}</span>
                </div>
                <StatusBadge status={prescription.status} />
            </header>

            {prescription.medicines?.length ? (
                <MedicineTable medicines={prescription.medicines} />
            ) : (
                <p className="subtle">No medicines on this prescription.</p>
            )}

            {prescription.generalInstructions && (
                <div className="alert alert-info">
                    <div className="stack-sm">
                        <strong>Doctor's advice</strong>
                        <span>{prescription.generalInstructions}</span>
                    </div>
                </div>
            )}
        </article>
    </Card>
);

export const PrescriptionsPage = () => {
    const prescriptions = usePrescriptions();

    return (
        <div className="stack">
            <PageHeader
                title="Prescriptions"
                description="Medicines your doctors have prescribed. Always follow the dose on your prescription."
            />
            <RequireProfile what="prescriptions">
                <QueryState
                    query={prescriptions}
                    empty={
                        <Card>
                            <EmptyState
                                icon={Pill}
                                title="No prescriptions yet"
                                description="When a doctor prescribes after your appointment, it will show up here."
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
