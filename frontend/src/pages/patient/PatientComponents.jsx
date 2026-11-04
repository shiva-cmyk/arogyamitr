import { Link } from "react-router-dom";
import { UserRoundPlus } from "lucide-react";

import { EmptyState, Spinner, ErrorState } from "../../components/ui";
import { useProfile } from "./patientData";

export const ProfileRequired = ({ what = "this" }) => (
    <EmptyState
        icon={UserRoundPlus}
        title="Set up your health profile first"
        description={`We need a few basic details before you can use ${what}. It takes about a minute.`}
        action={
            <Link className="btn btn-primary" to="/patient/profile">
                Create my profile
            </Link>
        }
    />
);

// Renders children only once the patient profile exists; otherwise guides
// the patient to create it.
export const RequireProfile = ({ what, children }) => {
    const profile = useProfile();

    if (profile.isPending) return <Spinner />;
    if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;
    if (!profile.data) return <ProfileRequired what={what} />;

    return children;
};
