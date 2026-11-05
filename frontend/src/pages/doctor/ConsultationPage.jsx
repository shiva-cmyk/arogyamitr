import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "../../components/ui";
import { ConsultationRoom } from "../../components/consult/ConsultationRoom";

const LINKS = {
    back: "/doctor/appointments?tab=upcoming",
    prescribe: (appointmentId) => `/doctor/prescriptions/new?appointmentId=${appointmentId}`,
};

export const ConsultationPage = () => {
    const { t } = useTranslation("doctor");
    const { appointmentId } = useParams();

    return (
        <div className="stack">
            <PageHeader
                title={t("consultation.title")}
                actions={
                    <Link to={LINKS.back} className="btn btn-ghost">
                        <ArrowLeft size={16} aria-hidden /> {t("nav.appointments")}
                    </Link>
                }
            />
            <ConsultationRoom appointmentId={appointmentId} links={LINKS} />
        </div>
    );
};
