import { useState } from "react";
import { Link } from "react-router-dom";
import { MessageSquare, Video } from "lucide-react";

import { formatTime } from "../../lib/format";
import { Badge, Button, Modal } from "../ui";
import { MessagesPanel } from "./MessagesPanel";
import { consultWindowOf, isVideo, useNow, videoCallState } from "./consultUtils";

export const ModeBadge = ({ appointment }) =>
    isVideo(appointment) ? (
        <Badge tone="info">
            <Video size={14} aria-hidden /> Video
        </Badge>
    ) : null;

// "Join video call" (live only inside the call window) and "Messages",
// for one appointment card. `callPath` is where the call screen lives.
export const AppointmentConsultActions = ({ appointment, callPath, otherName }) => {
    const [messagesOpen, setMessagesOpen] = useState(false);
    const now = useNow(30000);
    const callState = videoCallState(appointment, now);

    return (
        <>
            {callState === "open" && (
                <Link to={callPath} className="btn btn-primary btn-sm">
                    <Video size={16} aria-hidden /> Join video call
                </Link>
            )}
            {callState === "early" && (
                <>
                    <Button size="sm" variant="secondary" disabled>
                        <Video size={16} aria-hidden /> Join video call
                    </Button>
                    <span className="subtle">Opens {formatTime(consultWindowOf(appointment).opensAt)}</span>
                </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setMessagesOpen(true)}>
                <MessageSquare size={16} aria-hidden /> Messages
            </Button>
            {messagesOpen && (
                <Modal title={`Messages with ${otherName}`} onClose={() => setMessagesOpen(false)}>
                    <MessagesPanel appointmentId={appointment._id} otherName={otherName} />
                </Modal>
            )}
        </>
    );
};
