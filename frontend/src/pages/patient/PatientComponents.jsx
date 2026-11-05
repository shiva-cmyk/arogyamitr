import { Link } from "react-router-dom";
import { UserRoundPlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState, Spinner, ErrorState } from "../../components/ui";
import { useProfile } from "./patientData";

// `what` names the feature the patient tried to open, one of the keys under
// `patient:profileRequired.description` (appointments, booking,
// prescriptions, reports, sharing, health, medicines). Anything else gets a
// generic sentence.
const FEATURES = ["appointments", "booking", "prescriptions", "reports", "sharing", "health", "medicines"];

export const ProfileRequired = ({ what }) => {
    const { t } = useTranslation("patient");
    const feature = FEATURES.includes(what) ? what : "generic";

    return (
        <EmptyState
            icon={UserRoundPlus}
            title={t("profileRequired.title")}
            description={t(`profileRequired.description.${feature}`)}
            action={
                <Link className="btn btn-primary" to="/patient/profile">
                    {t("profileRequired.create")}
                </Link>
            }
        />
    );
};

// Renders children only once the patient profile exists; otherwise guides
// the patient to create it.
export const RequireProfile = ({ what, children }) => {
    const profile = useProfile();

    if (profile.isPending) return <Spinner />;
    if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;
    if (!profile.data) return <ProfileRequired what={what} />;

    return children;
};
