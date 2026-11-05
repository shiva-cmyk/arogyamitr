import { Link } from "react-router-dom";
import { HeartPulse } from "lucide-react";

import { PRIVACY_NOTICE_VERSION } from "../../lib/privacy";

const Section = ({ title, children }) => (
    <section className="stack-sm">
        <h2>{title}</h2>
        {children}
    </section>
);

// Plain-language notice under the Digital Personal Data Protection Act, 2023
// and the DPDP Rules, 2025. Have it reviewed by counsel before launch and
// fill in the grievance officer's details.
export const PrivacyNoticePage = () => (
    <div className="content" style={{ maxWidth: 760, margin: "0 auto", padding: "var(--space-5) var(--space-4)" }}>
        <article className="card stack">
            <Link to="/" className="brand" style={{ padding: 0 }}>
                <HeartPulse size={24} aria-hidden /> Arogya Mitra
            </Link>
            <header className="stack-sm">
                <h1>Privacy notice</h1>
                <p className="muted">
                    Version {PRIVACY_NOTICE_VERSION}. This explains, in plain words, what personal data
                    Arogya Mitra collects, why, who can see it, and the rights you have over it.
                </p>
            </header>

            <Section title="The short version">
                <ul>
                    <li>Your health records belong to you. Doctors see them only when you share them, for as long as you choose.</li>
                    <li>We never sell your data and never use it for advertising.</li>
                    <li>Your data is stored in India and the most sensitive parts are encrypted.</li>
                    <li>You can download everything we hold about you, or delete your account, at any time from Privacy &amp; sharing.</li>
                </ul>
            </Section>

            <Section title="Who we are">
                <p>
                    Arogya Mitra (&quot;we&quot;) runs this platform and decides how your personal data is used. Under
                    India&apos;s Digital Personal Data Protection Act, 2023 we are the <em>Data Fiduciary</em> and you
                    are the <em>Data Principal</em>.
                </p>
            </Section>

            <Section title="What we collect">
                <ul>
                    <li><strong>Account details:</strong> name, email, mobile number (optional) and password (stored only as a one-way hash).</li>
                    <li><strong>Health profile:</strong> date of birth, gender, blood group, height, weight, allergies, conditions and an emergency contact.</li>
                    <li><strong>Health records:</strong> reports you upload, values read from them, prescriptions, appointments and notes, and vitals from your devices or entered by you.</li>
                    <li><strong>Emergencies:</strong> your location when you raise an SOS, and the status of the response.</li>
                    <li><strong>Security data:</strong> the devices signed in to your account, and records of who viewed your health record.</li>
                </ul>
            </Section>

            <Section title="Why we use it">
                <ul>
                    <li>To run your account and show you your own records.</li>
                    <li>To book appointments and let the doctors you choose see what you share with them.</li>
                    <li>To send an SOS to the nearest available hospital and let it track the ambulance to you.</li>
                    <li>To alert you, and doctors you share vitals with, about readings outside safe ranges.</li>
                    <li>Only if you switch it on: to read lab values from your reports using an AI service. Names and contact details are removed first, and images are sent only with your separate permission.</li>
                    <li>To keep the service secure and to meet our legal duties.</li>
                </ul>
                <p>
                    We rely on your consent, which you give when you create an account and each time you share
                    records. You can withdraw consent at any time; it doesn&apos;t affect what was done before.
                    In a medical emergency we may process data needed to help you without waiting for consent,
                    as the law allows.
                </p>
            </Section>

            <Section title="Who can see your data">
                <ul>
                    <li><strong>Doctors you share with</strong>, only the parts you pick, until the sharing ends or you stop it. Every view is logged and shown to you.</li>
                    <li><strong>The hospital handling your SOS</strong>, which sees your location and the emergency details in your health profile.</li>
                    <li><strong>Service providers</strong> that host the platform, send email and (only with your consent) read reports. They act on our instructions and may not use your data for anything else.</li>
                    <li><strong>Authorities</strong>, only when the law requires it.</li>
                </ul>
            </Section>

            <Section title="How long we keep it">
                <p>
                    We keep your data while your account is open. When you delete your account, we erase your
                    profile, reports, files, vitals, notifications and sharing permissions. Doctors and hospitals
                    must keep records of consultations and prescriptions by law (generally at least 3 years), so
                    we keep those, with your name and contact details removed. Security logs are kept for one year.
                </p>
            </Section>

            <Section title="How we protect it">
                <p>
                    Data is encrypted in transit and stored in India. Allergies, medical history, emergency contact
                    numbers, clinical notes and report text are additionally encrypted field by field. Sign-ins use
                    short-lived tokens, and you can see and sign out every device from Account &amp; security. If a
                    breach ever affects your data, we will tell you and the Data Protection Board of India as the
                    law requires.
                </p>
            </Section>

            <Section title="Your rights">
                <ul>
                    <li><strong>Access and download</strong> a copy of your data (Privacy &amp; sharing, &quot;Download my data&quot;).</li>
                    <li><strong>Correct and update</strong> your details from your profile.</li>
                    <li><strong>Erase</strong> your account (Privacy &amp; sharing, &quot;Delete my account&quot;). There is a 7-day waiting period during which you can cancel.</li>
                    <li><strong>Withdraw consent</strong> to sharing or AI processing at any time.</li>
                    <li><strong>Nominate</strong> someone to exercise these rights if you die or become unable to.</li>
                    <li><strong>Complain</strong> to our grievance officer, and then to the Data Protection Board of India if you are not satisfied.</li>
                </ul>
            </Section>

            <Section title="Children">
                <p>
                    Accounts are for adults. A parent or lawful guardian may manage a child&apos;s health records,
                    and gives consent on the child&apos;s behalf.
                </p>
            </Section>

            <Section title="Contact and grievances">
                <p>
                    Grievance Officer, Arogya Mitra: <a href="mailto:privacy@arogyamitra.in">privacy@arogyamitra.in</a>.
                    We reply within 30 days.
                </p>
            </Section>

            <Section title="Changes to this notice">
                <p>
                    If we change this notice in a way that matters, we will tell you in the app and ask for your
                    consent again where the law requires it.
                </p>
            </Section>

            <p className="muted">
                <Link to="/">Back to Arogya Mitra</Link>
            </p>
        </article>
    </div>
);
