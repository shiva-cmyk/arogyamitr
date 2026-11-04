import { useEffect, useRef } from "react";

import socket from "../socket";

// Subscribes to a Socket.IO event for the lifetime of the component.
// The latest handler is always used, so callers needn't memoise it.
export const useSocketEvent = (event, handler) => {
    const handlerRef = useRef(handler);

    useEffect(() => {
        handlerRef.current = handler;
    });

    useEffect(() => {
        const listener = (payload) => handlerRef.current(payload);

        socket.on(event, listener);
        return () => socket.off(event, listener);
    }, [event]);
};
