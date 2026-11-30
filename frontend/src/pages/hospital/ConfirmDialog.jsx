import { useTranslation } from "react-i18next";

import { Button, Modal } from "../../components/ui";
import { useStableCallback } from "./hospitalApi";

// Yes/no confirmation for irreversible actions. Can't be dismissed while
// the action is in flight.
export const ConfirmDialog = ({
    title,
    children,
    confirmLabel,
    tone = "danger",
    pending,
    error,
    confirmDisabled,
    onConfirm,
    onClose,
}) => {
    const { t } = useTranslation("hospital");
    const close = useStableCallback(() => !pending && onClose());

    return (
        <Modal
            title={title}
            onClose={close}
            footer={
                <>
                    <Button variant="secondary" onClick={close} disabled={pending}>
                        {t("shared.goBack")}
                    </Button>
                    <Button
                        variant={tone === "danger" ? "danger" : "primary"}
                        loading={pending}
                        disabled={confirmDisabled}
                        onClick={onConfirm}
                    >
                        {confirmLabel ?? t("common:actions.confirm")}
                    </Button>
                </>
            }
        >
            <div className="stack">{children}</div>
            {error && (
                <p role="alert" style={{ color: "var(--danger-600)", fontWeight: 600 }}>
                    {error.message}
                </p>
            )}
        </Modal>
    );
};
