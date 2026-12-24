// The theme first, so that every component style comes after it: the skin's fonts, its tokens, the page, this application's values.
import "./shared/ui/theme/fonts.ts";
import "./shared/ui/theme/skin.css";
import "./shared/ui/theme/base.css";
import "./shared/ui/theme/overrides.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { onStaleChunk } from "./shared/lib/staleChunk.ts";
import { applyTheme, readTheme } from "./shared/lib/theme.ts";
import { router } from "./router.tsx";

// Before the first paint: no flash of the other scheme.
applyTheme(readTheme());

// Vite's event for a lazy page whose chunk does not load.
window.addEventListener("vite:preloadError", () => onStaleChunk(Date.now()));

// app FR-15: the service worker that shows the pushes, wherever the browser has one (a secure context only).
if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
