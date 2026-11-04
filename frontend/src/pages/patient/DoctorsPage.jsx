import { useState } from "react";
import { Building2, MapPin, SearchX, Stethoscope } from "lucide-react";

import { formatCurrency } from "../../lib/format";
import { Badge, Button, Card, EmptyState, PageHeader, QueryState, TextField } from "../../components/ui";
import { BookingModal } from "./BookingModal";
import { COMMON_SPECIALIZATIONS, useDoctorSearch } from "./patientData";

const DoctorCard = ({ doctor, onBook }) => (
    <Card tight className="stack-sm">
        <div className="stack-sm" style={{ gap: 2 }}>
            <h3>{doctor.name}</h3>
            <div className="row" style={{ gap: "var(--space-2)" }}>
                <Badge tone="brand">{doctor.specialization}</Badge>
                {doctor.experience ? <span className="subtle">{doctor.experience} yrs experience</span> : null}
            </div>
            {doctor.qualification && <span className="subtle">{doctor.qualification}</span>}
        </div>
        <div className="stack-sm" style={{ gap: 2 }}>
            <span className="row" style={{ gap: 6 }}>
                <Building2 size={16} aria-hidden /> {doctor.hospital?.hospitalName}
            </span>
            {doctor.hospital?.address?.city && (
                <span className="row subtle" style={{ gap: 6 }}>
                    <MapPin size={16} aria-hidden />
                    {[doctor.hospital.address.city, doctor.hospital.address.state].filter(Boolean).join(", ")}
                </span>
            )}
        </div>
        {doctor.bio && <p className="muted" style={{ fontSize: "0.9rem" }}>{doctor.bio}</p>}
        <div className="row-between" style={{ marginTop: "auto", paddingTop: "var(--space-2)" }}>
            <span>
                {doctor.consultationFee ? (
                    <>
                        <strong>{formatCurrency(doctor.consultationFee)}</strong>{" "}
                        <span className="subtle">consultation</span>
                    </>
                ) : (
                    <span className="subtle">Fee on request</span>
                )}
            </span>
            <Button onClick={() => onBook(doctor)} aria-label={`Book an appointment with ${doctor.name}`}>
                Book
            </Button>
        </div>
    </Card>
);

export const DoctorsPage = () => {
    const [q, setQ] = useState("");
    const [specialization, setSpecialization] = useState("");
    const [city, setCity] = useState("");
    const [page, setPage] = useState(1);
    const [booking, setBooking] = useState(null);

    const doctors = useDoctorSearch({ q, specialization, city, page });

    const onFilter = (setter) => (event) => {
        setter(event.target.value);
        setPage(1);
    };

    return (
        <div className="stack">
            <PageHeader
                title="Find a doctor"
                description="Verified doctors at verified hospitals. Book a time that suits you."
            />

            <Card tight>
                <form
                    role="search"
                    className="grid"
                    style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
                    onSubmit={(e) => e.preventDefault()}
                >
                    <TextField
                        label="Search"
                        type="search"
                        placeholder="Doctor, specialty or hospital"
                        value={q}
                        onChange={onFilter(setQ)}
                    />
                    <TextField
                        label="Specialization"
                        list="patient-specializations"
                        placeholder="Any"
                        value={specialization}
                        onChange={onFilter(setSpecialization)}
                    />
                    <TextField
                        label="City"
                        placeholder="e.g. Hyderabad"
                        value={city}
                        onChange={onFilter(setCity)}
                    />
                    <datalist id="patient-specializations">
                        {COMMON_SPECIALIZATIONS.map((item) => <option key={item} value={item} />)}
                    </datalist>
                </form>
            </Card>

            <QueryState
                query={doctors}
                isEmpty={(data) => !data?.items?.length}
                empty={
                    <EmptyState
                        icon={SearchX}
                        title="No doctors match your search"
                        description="Try a different name, specialization or city."
                    />
                }
            >
                {(data) => (
                    <div className="stack" aria-busy={doctors.isFetching || undefined}>
                        <p className="subtle" role="status">
                            {data.total} doctor{data.total === 1 ? "" : "s"} found
                        </p>
                        <div className="grid">
                            {data.items.map((doctor) => (
                                <DoctorCard key={doctor._id} doctor={doctor} onBook={setBooking} />
                            ))}
                        </div>
                        {data.totalPages > 1 && (
                            <nav className="row" style={{ justifyContent: "center" }} aria-label="Pages">
                                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                    Previous
                                </Button>
                                <span className="muted">
                                    Page {data.page} of {data.totalPages}
                                </span>
                                <Button
                                    variant="secondary"
                                    disabled={page >= data.totalPages}
                                    onClick={() => setPage(page + 1)}
                                >
                                    Next
                                </Button>
                            </nav>
                        )}
                    </div>
                )}
            </QueryState>

            {booking && <BookingModal doctor={booking} onClose={() => setBooking(null)} />}

            <p className="subtle row" style={{ gap: 6 }}>
                <Stethoscope size={16} aria-hidden /> Only doctors verified by their hospital are listed.
            </p>
        </div>
    );
};
