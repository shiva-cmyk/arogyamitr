import { useEffect } from "react";

// Opens the palette on Ctrl+K / Cmd+K anywhere in the app.
export const usePaletteShortcut = (onOpen) => {
    useEffect(() => {
        const onKey = (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                onOpen();
            }
        };

        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onOpen]);
};
