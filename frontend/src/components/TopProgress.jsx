import { useIsFetching, useIsMutating } from "@tanstack/react-query";

// Slim bar under the top edge while anything is loading or saving, so the
// app never feels stuck.
export const TopProgress = () => {
    const busy = useIsFetching() + useIsMutating() > 0;

    return <div className={`top-progress ${busy ? "is-busy" : ""}`} aria-hidden />;
};
