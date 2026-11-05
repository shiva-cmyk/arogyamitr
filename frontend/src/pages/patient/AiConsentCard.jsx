import { Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { Card } from "../../components/ui";
import { keys, useProfile } from "./patientData";

// Consent for sending report content to the AI provider (DECISIONS D5).
export const AiConsentCard = () => {
    const { t } = useTranslation("patient");
    const queryClient = useQueryClient();
    const profile = useProfile();
    const consent = profile.data?.aiConsent || { text: false, images: false };

    const save = useMutation({
        mutationFn: (next) => api("/patients/ai-consent", { method: "PUT", body: next }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.profile }),
    });

    const set = (next) => save.mutate({ ...consent, ...next });

    return (
        <Card title={<span className="row"><Sparkles size={18} aria-hidden /> {t("aiConsent.title")}</span>}>
            <div className="stack">
                <p className="muted">{t("aiConsent.intro")}</p>

                <label className="row" style={{ alignItems: "flex-start" }}>
                    <input
                        type="checkbox"
                        checked={consent.text}
                        disabled={save.isPending || !profile.data}
                        onChange={(e) => set({ text: e.target.checked, images: e.target.checked && consent.images })}
                        style={{ marginTop: 4 }}
                    />
                    <span>
                        <strong>{t("aiConsent.text.title")}</strong>
                        <br />
                        <span className="subtle">{t("aiConsent.text.help")}</span>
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
                        <strong>{t("aiConsent.images.title")}</strong>
                        <br />
                        <span className="subtle">{t("aiConsent.images.help")}</span>
                    </span>
                </label>

                {consent.updatedAt && (
                    <span className="subtle">{t("aiConsent.lastChanged", { date: formatDateTime(consent.updatedAt) })}</span>
                )}
                {save.isError && <p className="error">{save.error.message}</p>}
            </div>
        </Card>
    );
};
