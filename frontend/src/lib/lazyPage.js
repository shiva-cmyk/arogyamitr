import { lazy } from "react";

// Lazily loads a named page export, so each role area is its own chunk
// (a patient never downloads the hospital console).
export const lazyPage = (loader, name) =>
    lazy(() => loader().then((module) => ({ default: module[name] })));
