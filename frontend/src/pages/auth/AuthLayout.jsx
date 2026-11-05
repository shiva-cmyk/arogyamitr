import { Link } from "react-router-dom";
import { HeartPulse } from "lucide-react";

// Card layout shared by the signed-out pages (sign in, register, password
// reset), with the privacy notice link every public page carries.
export const AuthLayout = ({ title, subtitle, children }) => (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "var(--space-4)" }}>
        <div className="stack" style={{ width: "min(440px, 100%)" }}>
            <div className="card stack">
                <div className="brand" style={{ padding: 0 }}>
                    <HeartPulse size={26} aria-hidden /> Arogya Mitra
                </div>
                <div className="stack-sm">
                    <h1>{title}</h1>
                    {subtitle && <p className="muted">{subtitle}</p>}
                </div>
                {children}
            </div>
            <footer className="subtle" style={{ textAlign: "center" }}>
                <Link to="/privacy-notice">Privacy notice</Link>
            </footer>
        </div>
    </div>
);
