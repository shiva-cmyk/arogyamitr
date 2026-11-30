import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { Spinner } from "./ui";
import { useAuth } from "../lib/auth";
import { homePathFor } from "../lib/roles";

export const RequireRole = ({ role }) => {
    const { t } = useTranslation("common");
    const { status, user } = useAuth();
    const location = useLocation();

    if (status === "loading") {
        return <Spinner label={t("routing.openingAccount")} />;
    }

    if (status !== "authenticated") {
        return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    }

    if (user.role !== role) {
        return <Navigate to={homePathFor(user.role)} replace />;
    }

    return <Outlet />;
};

export const Home = () => {
    const { status, user } = useAuth();

    if (status === "loading") return <Spinner />;
    return <Navigate to={status === "authenticated" ? homePathFor(user.role) : "/login"} replace />;
};

export const NotFound = () => {
    const { t } = useTranslation("common");

    return (
        <div className="content stack" style={{ alignItems: "center", paddingTop: "15vh" }}>
            <h1>{t("routing.notFound")}</h1>
            <a href="/">{t("routing.goHome")}</a>
        </div>
    );
};
