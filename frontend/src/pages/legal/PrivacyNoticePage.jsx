import { Link } from "react-router-dom";
import { HeartPulse } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { PRIVACY_NOTICE_VERSION } from "../../lib/privacy";

const GRIEVANCE_EMAIL = "privacy@arogyamitra.in";

// Markup a notice sentence may contain: <strong>, <em> and the grievance
// officer's email link.
const MARKUP = {
    strong: <strong />,
    em: <em />,
    mailLink: <a href={`mailto:${GRIEVANCE_EMAIL}`} />,
};

const Section = ({ title, children }) => (
    <section className="stack-sm">
        <h2>{title}</h2>
        {children}
    </section>
);

const Paragraph = ({ i18nKey }) => {
    const { t } = useTranslation("legal");
    return (
        <p>
            <Trans t={t} i18nKey={i18nKey} values={{ email: GRIEVANCE_EMAIL }} components={MARKUP} />
        </p>
    );
};

const List = ({ prefix, items }) => {
    const { t } = useTranslation("legal");
    return (
        <ul>
            {items.map((item) => (
                <li key={item}>
                    <Trans t={t} i18nKey={`${prefix}.${item}`} components={MARKUP} />
                </li>
            ))}
        </ul>
    );
};

// Plain-language notice under the Digital Personal Data Protection Act, 2023
// and the DPDP Rules, 2025. Have it reviewed by counsel before launch and
// fill in the grievance officer's details. The English text in
// locales/en/legal.json is the reference; Hindi and Telugu translate it.
export const PrivacyNoticePage = () => {
    const { t } = useTranslation("legal");

    return (
        <div className="content" style={{ maxWidth: 760, margin: "0 auto", padding: "var(--space-5) var(--space-4)" }}>
            <article className="card stack">
                <Link to="/" className="brand" style={{ padding: 0 }}>
                    <HeartPulse size={24} aria-hidden /> {t("common:app.name")}
                </Link>
                <header className="stack-sm">
                    <h1>{t("title")}</h1>
                    <p className="muted">{t("intro", { version: PRIVACY_NOTICE_VERSION })}</p>
                </header>

                <Section title={t("short.title")}>
                    <List prefix="short.items" items={["ownership", "noSale", "storage", "control"]} />
                </Section>

                <Section title={t("who.title")}>
                    <Paragraph i18nKey="who.body" />
                </Section>

                <Section title={t("collect.title")}>
                    <List prefix="collect.items" items={["account", "profile", "records", "emergencies", "security"]} />
                </Section>

                <Section title={t("use.title")}>
                    <List prefix="use.items" items={["account", "appointments", "sos", "alerts", "ai", "security"]} />
                    <Paragraph i18nKey="use.consent" />
                </Section>

                <Section title={t("see.title")}>
                    <List prefix="see.items" items={["doctors", "hospital", "providers", "authorities"]} />
                </Section>

                <Section title={t("retention.title")}>
                    <Paragraph i18nKey="retention.body" />
                </Section>

                <Section title={t("protect.title")}>
                    <Paragraph i18nKey="protect.body" />
                </Section>

                <Section title={t("rights.title")}>
                    <List
                        prefix="rights.items"
                        items={["access", "correct", "erase", "withdraw", "nominate", "complain"]}
                    />
                </Section>

                <Section title={t("children.title")}>
                    <Paragraph i18nKey="children.body" />
                </Section>

                <Section title={t("contact.title")}>
                    <Paragraph i18nKey="contact.body" />
                </Section>

                <Section title={t("changes.title")}>
                    <Paragraph i18nKey="changes.body" />
                </Section>

                <p className="muted">
                    <Link to="/">{t("back")}</Link>
                </p>
            </article>
        </div>
    );
};
