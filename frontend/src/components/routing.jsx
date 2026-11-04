import { Navigate, Outlet, useLocation } from "react-router-dom";

import { Spinner } from "./ui";
import { useAuth } from "../lib/auth";
import { homePathFor } from "../lib/roles";

export const RequireRole = ({ role }) => {
    const { status, user } = useAuth();
    const location = useLocation();

    if (status === "loading") {
        return <Spinner label="Opening your account…" />;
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

export const NotFound = () => (
    <div className="content stack" style={{ alignItems: "center", paddingTop: "15vh" }}>
        <h1>Page not found</h1>
        <a href="/">Go to your home page</a>
    </div>
);
