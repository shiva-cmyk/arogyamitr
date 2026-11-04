import { Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { Card } from "../../components/ui";
import { keys, useProfile } from "./patientData";

// Consent for sending report content to the AI provider (DECISIONS D5).
export const AiConsentCard = () => {
    const queryClient = useQueryClient();
    const profile = useProfile();
    const consent = profile.data?.aiConsent || { text: false, images: false };

    const save = useMutation({
        mutationFn: (next) => api("/patients/ai-consent", { method: "PUT", body: next }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.profile }),
    });

    const set = (next) => save.mutate({ ...consent, ...next });

    return (
        <Card title={<span className="row"><Sparkles size={18} aria-hidden /> AI report reading</span>}>
            <div className="stack">
                <p className="muted">
                    Arogya Mitra can read the values in reports you upload and explain them in
                    plain language, using Google's Gemini AI. It is off until you turn it on.
                </p>

                <label className="row" style={{ alignItems: "flex-start" }}>
                    <input
                        type="checkbox"
                        checked={consent.text}
                        disabled={save.isPending || !profile.data}
                        onChange={(e) => set({ text: e.target.checked, images: e.target.checked && consent.images })}
                        style={{ marginTop: 4 }}
                    />
                    <span>
                        <strong>Read my text-based PDF reports</strong>
                        <br />
                        <span className="subtle">
                            Your name, phone, email and ID numbers are removed before anything is sent.
                        </span>
                    </span>
                </label>

                <label className="row" style={{ alignItems: "flex-start" }}>
                    <input
                        type="checkbox"
                        checked={consent.images}
                        disabled={save.isPending || !consent.text}
                        onChange={(e) => set({ images: e.target.checked })}
                        style={{ marginTop: 4 }}
                    />
                    <span>
                        <strong>Also read scans and photos</strong>
                        <br />
                        <span className="subtle">
                            Images are sent as they are, so personal details printed on them
                            can't be removed.
                        </span>
                    </span>
                </label>

                {consent.updatedAt && (
                    <span className="subtle">Last changed {formatDateTime(consent.updatedAt)}</span>
                )}
                {save.isError && <p className="error">{save.error.message}</p>}
            </div>
        </Card>
    );
};
