import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthContext";
import { setUpNotificationChannels } from "../push/push";
import { appLanguage } from "./appLanguage";
import { normalizeLanguage } from "./languages";

// Current language plus a change() that applies it at once, saves it on the
// phone and, when signed in, on the account (PUT /api/auth/preferences).
export const useLanguage = () => {
    const { i18n } = useTranslation();
    const { status, updateUser } = useAuth();
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);

    const change = useCallback(
        async (code) => {
            setSaving(true);
            setSaveFailed(false);
            const result = await appLanguage.choose(code, { signedIn: status === "authenticated" });
            setSaving(false);
            if (result.error) setSaveFailed(true);
            if (result.user?.preferredLanguage) updateUser({ preferredLanguage: result.user.preferredLanguage });
            // Android shows notification channel names in the system settings.
            setUpNotificationChannels().catch(() => {});
            return result;
        },
        [status, updateUser]
    );

    return { language: normalizeLanguage(i18n.resolvedLanguage || i18n.language) || "en", change, saving, saveFailed };
};
