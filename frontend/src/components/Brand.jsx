// The Arogya Mitra identity: a pulse line on the peacock-to-marigold
// gradient. The same line animates across hero panels.

const PULSE_ICON = "M5 17h5l2.2-6 3.6 12 3-9 1.6 3H27";
const PULSE_WIDE =
    "M0 40h180l14-22 16 40 18-52 16 46 10-12h140l12-18 14 34 16-44 14 38 10-10h160l14-22 16 40 18-52 16 46 10-12h220";

export const BrandMark = ({ size = 28 }) => (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false">
        <path d={PULSE_ICON} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

// Decorative heartbeat drawn along the bottom of a .hero panel.
export const PulseLine = () => (
    <svg className="pulse-line" viewBox="0 0 1000 64" preserveAspectRatio="none" aria-hidden focusable="false">
        <path d={PULSE_WIDE} vectorEffect="non-scaling-stroke" />
    </svg>
);

// Gradient banner for the top of a page.
export const Hero = ({ eyebrow, title, description, actions, children }) => (
    <section className="hero">
        <PulseLine />
        <div className="stack">
            <div className="stack-sm">
                {eyebrow && <span className="hero-eyebrow">{eyebrow}</span>}
                <h1>{title}</h1>
                {description && <p>{description}</p>}
            </div>
            {actions && <div className="row">{actions}</div>}
            {children}
        </div>
    </section>
);

// Initials on the brand gradient.
export const Avatar = ({ name }) => {
    const initials = String(name || "")
        .replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, "")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0].toUpperCase())
        .join("");

    return (
        <span className="avatar" aria-hidden>
            {initials || "?"}
        </span>
    );
};
