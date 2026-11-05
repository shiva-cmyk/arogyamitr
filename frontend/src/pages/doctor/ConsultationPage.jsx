import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "../../components/ui";
import { ConsultationRoom } from "../../components/consult/ConsultationRoom";

const LINKS = {
    back: "/doctor/appointments?tab=upcoming",
    prescribe: (appointmentId) => `/doctor/prescriptions/new?appointmentId=${appointmentId}`,
};

export const ConsultationPage = () => {
    const { appointmentId } = useParams();

    return (
        <div className="stack">
            <PageHeader
                title="Video consultation"
                actions={
                    <Link to={LINKS.back} className="btn btn-ghost">
                        <ArrowLeft size={16} aria-hidden /> Appointments
                    </Link>
                }
            />
            <ConsultationRoom appointmentId={appointmentId} links={LINKS} />
        </div>
    );
};
