import { useState } from "react";
import { Link } from "react-router-dom";
import { MessageSquare, Video } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatTime } from "../../lib/format";
import { Badge, Button, Modal } from "../ui";
import { MessagesPanel } from "./MessagesPanel";
import { consultWindowOf, isVideo, useNow, videoCallState } from "./consultUtils";

export const ModeBadge = ({ appointment }) => {
    const { t } = useTranslation("consult");

    return isVideo(appointment) ? (
        <Badge tone="info">
            <Video size={14} aria-hidden /> {t("modeVideo")}
        </Badge>
    ) : null;
};

// "Join video call" (live only inside the call window) and "Messages",
// for one appointment card. `callPath` is where the call screen lives.
export const AppointmentConsultActions = ({ appointment, callPath, otherName }) => {
    const { t } = useTranslation("consult");
    const [messagesOpen, setMessagesOpen] = useState(false);
    const now = useNow(30000);
    const callState = videoCallState(appointment, now);

    return (
        <>
            {callState === "open" && (
                <Link to={callPath} className="btn btn-primary btn-sm">
                    <Video size={16} aria-hidden /> {t("joinVideoCall")}
                </Link>
            )}
            {callState === "early" && (
                <>
                    <Button size="sm" variant="secondary" disabled>
                        <Video size={16} aria-hidden /> {t("joinVideoCall")}
                    </Button>
                    <span className="subtle">
                        {t("opensAt", { time: formatTime(consultWindowOf(appointment).opensAt) })}
                    </span>
                </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setMessagesOpen(true)}>
                <MessageSquare size={16} aria-hidden /> {t("messages.title")}
            </Button>
            {messagesOpen && (
                <Modal title={t("messages.withName", { name: otherName })} onClose={() => setMessagesOpen(false)}>
                    <MessagesPanel appointmentId={appointment._id} otherName={otherName} />
                </Modal>
            )}
        </>
    );
};
