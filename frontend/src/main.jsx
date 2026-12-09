import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Outlet, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/outfit";

import "./index.css";
import { DemoBanner } from "./components/DemoBanner";
import { i18nReady } from "./i18n";
import { AuthProvider } from "./lib/auth";
import { routes } from "./routes";

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30000,
            // Don't hammer the API on auth/validation errors.
            retry: (count, error) => count < 2 && !(error?.status >= 400 && error?.status < 500),
            refetchOnWindowFocus: true,
        },
    },
});

const router = createBrowserRouter([
    {
        element: (
            <AuthProvider>
                <Outlet />
            </AuthProvider>
        ),
        children: routes,
    },
]);

// Render once the detected language's strings are loaded, so the first
// paint is already in the user's language (Hindi/Telugu load lazily).
const render = () =>
    createRoot(document.getElementById("root")).render(
        <StrictMode>
            <QueryClientProvider client={queryClient}>
                {/* Only rendered in a VITE_DEMO_BANNER=true build; above the
                    router so it sits at the top of every page. */}
                <DemoBanner />
                <RouterProvider router={router} />
            </QueryClientProvider>
        </StrictMode>
    );

i18nReady.then(render, render);
