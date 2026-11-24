import { useState, useEffect, useId, useRef } from "react";
import { AlertTriangle, Inbox, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { statusLabel } from "../lib/labels";

export const Button = ({
    variant = "primary",
    size,
    block,
    loading,
    className = "",
    children,
    ...props
}) => (
    <button
        type="button"
        className={[
            "btn",
            `btn-${variant}`,
            size && `btn-${size}`,
            block && "btn-block",
            className,
        ]
            .filter(Boolean)
            .join(" ")}
        disabled={loading || props.disabled}
        aria-busy={loading || undefined}
        {...props}
    >
        {loading && <span className="spinner" style={{ width: 16, height: 16 }} aria-hidden />}
        {children}
    </button>
);

export const Card = ({ title, actions, tight, className = "", children }) => (
    <section className={`card ${tight ? "card-tight" : ""} ${className}`}>
        {(title || actions) && (
            <div className="row-between" style={{ marginBottom: "var(--space-4)" }}>
                {title && <h2>{title}</h2>}
                {actions && <div className="row">{actions}</div>}
            </div>
        )}
        {children}
    </section>
);

export const PageHeader = ({ title, description, actions }) => (
    <header className="row-between" style={{ marginBottom: "var(--space-5)" }}>
        <div className="stack-sm">
            <h1>{title}</h1>
            {description && <p className="muted">{description}</p>}
        </div>
        {actions && <div className="row">{actions}</div>}
    </header>
);

// Label + control + hint/error, wired up for screen readers.
export const Field = ({ label, hint, error, children }) => {
    const id = useId();
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

    return (
        <div className="field">
            <label htmlFor={id}>{label}</label>
            {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
            {hint && !error && <span id={`${id}-hint`} className="hint">{hint}</span>}
            {error && <span id={`${id}-error`} className="error" role="alert">{error}</span>}
        </div>
    );
};

export const TextField = ({ label, hint, error, ...props }) => (
    <Field label={label} hint={hint} error={error}>
        {(a11y) => <input className="input" {...a11y} {...props} />}
    </Field>
);

export const TextArea = ({ label, hint, error, ...props }) => (
    <Field label={label} hint={hint} error={error}>
        {(a11y) => <textarea className="textarea" {...a11y} {...props} />}
    </Field>
);

// Options are { value, label } with translated labels; a bare string option
// is treated as a status-style enum value and labelled via common:enum.status.
export const Select = ({ label, hint, error, options, placeholder, ...props }) => {
    useTranslation();

    return (
        <Field label={label} hint={hint} error={error}>
            {(a11y) => (
                <select className="select" {...a11y} {...props}>
                    {placeholder !== undefined && <option value="">{placeholder}</option>}
                    {options.map((option) => {
                        const value = typeof option === "string" ? option : option.value;
                        const text = typeof option === "string" ? statusLabel(option) : option.label;
                        return (
                            <option key={value} value={value}>
                                {text}
                            </option>
                        );
                    })}
                </select>
            )}
        </Field>
    );
};

const STATUS_TONES = {
    success: ["CONFIRMED", "COMPLETED", "VERIFIED", "ACTIVE", "AVAILABLE", "HOSPITAL_ACCEPTED", "WITHIN_RANGE"],
    warning: ["PENDING", "REQUESTED", "ASSIGNED", "AWAITING_HOSPITAL", "PROCESSING", "EXPIRED"],
    danger: ["CANCELLED", "REJECTED", "REVOKED", "FAILED", "NO_HOSPITAL_AVAILABLE", "OFFLINE", "HIGH", "LOW", "CRITICAL"],
    info: ["AMBULANCE_ASSIGNED", "AMBULANCE_DISPATCHED", "ARRIVING", "PATIENT_PICKED_UP", "HOSPITAL_ARRIVED", "ON_TRIP"],
};

export const Badge = ({ tone, children }) => (
    <span className={`badge ${tone ? `badge-${tone}` : ""}`}>{children}</span>
);

export const StatusBadge = ({ status }) => {
    useTranslation();
    const tone = Object.keys(STATUS_TONES).find((key) => STATUS_TONES[key].includes(status));
    return (
        <Badge tone={tone}>
            <span className="badge-dot" aria-hidden />
            {statusLabel(status)}
        </Badge>
    );
};

export const Spinner = ({ label }) => {
    const { t } = useTranslation("common");

    return (
        <div className="row" role="status" style={{ justifyContent: "center", padding: "var(--space-5)" }}>
            <span className="spinner" aria-hidden />
            <span className="muted">{label ?? t("state.loading")}</span>
        </div>
    );
};

export const EmptyState = ({ icon: Icon = Inbox, title, description, action }) => (
    <div className="empty stack-sm" style={{ alignItems: "center" }}>
        <span className="empty-icon">
            <Icon size={26} aria-hidden />
        </span>
        <strong style={{ color: "var(--text)" }}>{title}</strong>
        {description && <p>{description}</p>}
        {action}
    </div>
);

export const ErrorState = ({ error, onRetry }) => {
    const { t } = useTranslation("common");

    return (
        <div className="alert alert-danger" role="alert">
            <AlertTriangle size={20} aria-hidden />
            <div className="stack-sm" style={{ flex: 1 }}>
                <strong>{t("state.somethingWrong")}</strong>
                <span>{error?.message || t("state.tryAgain")}</span>
            </div>
            {onRetry && (
                <Button variant="secondary" size="sm" onClick={onRetry}>
                    {t("actions.retry")}
                </Button>
            )}
        </div>
    );
};

export const Alert = ({ tone = "info", icon: Icon, title, children }) => (
    <div className={`alert alert-${tone}`} role={tone === "danger" ? "alert" : "status"}>
        {Icon && <Icon size={20} aria-hidden />}
        <div className="stack-sm">
            {title && <strong>{title}</strong>}
            {children && <div>{children}</div>}
        </div>
    </div>
);

// Renders loading / error / empty / content for a react-query result.
export const QueryState = ({ query, empty, isEmpty, children }) => {
    if (query.isPending) return <Skeleton />;
    if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

    const data = query.data;
    const nothing = isEmpty ? isEmpty(data) : Array.isArray(data) && data.length === 0;

    if (nothing && empty) return empty;

    return children(data);
};

export const Modal = ({ title, onClose, children, footer }) => {
    const { t } = useTranslation("common");
    const dialogRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const titleId = useId();

    useEffect(() => {
        onCloseRef.current = onClose;
    });

    // Runs once per open: focus moves into the dialog and returns to the
    // trigger on close, even if the parent re-renders with a new onClose.
    useEffect(() => {
        const previous = document.activeElement;
        dialogRef.current?.focus();

        const onKey = (event) => {
            if (event.key === "Escape") onCloseRef.current();
        };

        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            previous?.focus?.();
        };
    }, []);

    return (
        <div
            className="modal-backdrop"
            onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        >
            <div
                className="modal stack"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                ref={dialogRef}
            >
                <div className="row-between">
                    <h2 id={titleId}>{title}</h2>
                    <Button variant="ghost" size="sm" onClick={onClose} aria-label={t("actions.close")}>
                        <X size={18} />
                    </Button>
                </div>
                {children}
                {footer && <div className="row" style={{ justifyContent: "flex-end" }}>{footer}</div>}
            </div>
        </div>
    );
};

export const Tabs = ({ tabs, value, onChange, label }) => (
    <div className="tabs" role="tablist" aria-label={label}>
        {tabs.map((tab) => (
            <button
                key={tab.value}
                type="button"
                role="tab"
                className="tab"
                aria-selected={tab.value === value}
                onClick={() => onChange(tab.value)}
            >
                {tab.label}
            </button>
        ))}
    </div>
);

// Counts up to a number the first time it appears (and when it changes).
const CountUp = ({ value }) => {
    const [shown, setShown] = useState(value);
    const fromRef = useRef(0);

    useEffect(() => {
        // With reduced motion the first frame already shows the final value.
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const from = fromRef.current;
        const start = performance.now();
        const duration = reduced ? 1 : 700;
        let frame;

        const tick = (now) => {
            const progress = Math.min(1, (now - start) / duration);
            const eased = 1 - (1 - progress) ** 3;
            setShown(from + (value - from) * eased);
            if (progress < 1) frame = requestAnimationFrame(tick);
            else fromRef.current = value;
        };

        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [value]);

    const decimals = Number.isInteger(value) ? 0 : 1;
    return shown.toFixed(decimals);
};

export const Stat = ({ label, value, icon: Icon }) => (
    <div className="card card-tight stat">
        {Icon && (
            <span className="stat-icon">
                <Icon size={18} aria-hidden />
            </span>
        )}
        <span className="stat-value">
            {typeof value === "number" && Number.isFinite(value) ? <CountUp value={value} /> : value}
        </span>
        <span className="stat-label">{label}</span>
    </div>
);

// Shimmering placeholder shown while a list or card loads.
export const Skeleton = ({ lines = 3 }) => {
    const { t } = useTranslation("common");

    return (
        <div className="stack-sm" role="status" style={{ padding: "var(--space-2) 0" }}>
            <span className="visually-hidden">{t("state.loading")}</span>
            {Array.from({ length: lines }, (_, index) => (
                <span
                    key={index}
                    className="skeleton"
                    aria-hidden
                    style={{ height: 16, width: `${[92, 78, 56, 84, 64][index % 5]}%` }}
                />
            ))}
        </div>
    );
};

export const MedicalDisclaimer = () => {
    const { t } = useTranslation("common");
    return <p className="disclaimer">{t("disclaimer.medical")}</p>;
};
