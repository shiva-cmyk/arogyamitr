import { useState } from "react";
import { Building2, MapPin, SearchX, Stethoscope } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { formatCurrency } from "../../lib/format";
import { Badge, Button, Card, EmptyState, PageHeader, QueryState, TextField } from "../../components/ui";
import { BookingModal } from "./BookingModal";
import { COMMON_SPECIALIZATIONS, useDoctorSearch } from "./patientData";

const DoctorCard = ({ doctor, onBook }) => {
    const { t } = useTranslation("patient");

    return (
        <Card tight className="stack-sm">
            <div className="stack-sm" style={{ gap: 2 }}>
                <h3>{doctor.name}</h3>
                <div className="row" style={{ gap: "var(--space-2)" }}>
                    <Badge tone="brand">{doctor.specialization}</Badge>
                    {doctor.experience ? (
                        <span className="subtle">{t("doctors.experience", { count: doctor.experience })}</span>
                    ) : null}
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
                        <Trans
                            t={t}
                            i18nKey="doctors.consultationFee"
                            values={{ fee: formatCurrency(doctor.consultationFee) }}
                            components={{ strong: <strong />, muted: <span className="subtle" /> }}
                        />
                    ) : (
                        <span className="subtle">{t("doctors.feeOnRequest")}</span>
                    )}
                </span>
                <Button onClick={() => onBook(doctor)} aria-label={t("doctors.bookAria", { doctor: doctor.name })}>
                    {t("doctors.book")}
                </Button>
            </div>
        </Card>
    );
};

export const DoctorsPage = () => {
    const { t } = useTranslation("patient");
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
            <PageHeader title={t("doctors.title")} description={t("doctors.description")} />

            <Card tight>
                <form
                    role="search"
                    className="grid"
                    style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
                    onSubmit={(e) => e.preventDefault()}
                >
                    <TextField
                        label={t("doctors.search")}
                        type="search"
                        placeholder={t("doctors.searchPlaceholder")}
                        value={q}
                        onChange={onFilter(setQ)}
                    />
                    <TextField
                        label={t("doctors.specialization")}
                        list="patient-specializations"
                        placeholder={t("doctors.any")}
                        value={specialization}
                        onChange={onFilter(setSpecialization)}
                    />
                    <TextField
                        label={t("doctors.city")}
                        placeholder={t("doctors.cityPlaceholder")}
                        value={city}
                        onChange={onFilter(setCity)}
                    />
                    {/* The value is what the server searches; the label explains it in the user's language. */}
                    <datalist id="patient-specializations">
                        {COMMON_SPECIALIZATIONS.map((item) => (
                            <option key={item} value={item} label={t(`doctors.specializations.${item}`, { defaultValue: item })} />
                        ))}
                    </datalist>
                </form>
            </Card>

            <QueryState
                query={doctors}
                isEmpty={(data) => !data?.items?.length}
                empty={
                    <EmptyState
                        icon={SearchX}
                        title={t("doctors.empty.title")}
                        description={t("doctors.empty.body")}
                    />
                }
            >
                {(data) => (
                    <div className="stack" aria-busy={doctors.isFetching || undefined}>
                        <p className="subtle" role="status">
                            {t("doctors.found", { count: data.total })}
                        </p>
                        <div className="grid">
                            {data.items.map((doctor) => (
                                <DoctorCard key={doctor._id} doctor={doctor} onBook={setBooking} />
                            ))}
                        </div>
                        {data.totalPages > 1 && (
                            <nav className="row" style={{ justifyContent: "center" }} aria-label={t("doctors.pagesLabel")}>
                                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                                    {t("doctors.previous")}
                                </Button>
                                <span className="muted">
                                    {t("doctors.pageOf", { page: data.page, total: data.totalPages })}
                                </span>
                                <Button
                                    variant="secondary"
                                    disabled={page >= data.totalPages}
                                    onClick={() => setPage(page + 1)}
                                >
                                    {t("doctors.next")}
                                </Button>
                            </nav>
                        )}
                    </div>
                )}
            </QueryState>

            {booking && <BookingModal doctor={booking} onClose={() => setBooking(null)} />}

            <p className="subtle row" style={{ gap: 6 }}>
                <Stethoscope size={16} aria-hidden /> {t("doctors.verifiedNote")}
            </p>
        </div>
    );
};
