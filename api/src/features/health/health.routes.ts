import { readFileSync } from "node:fs";
import { Router } from "express";
import type { Clock } from "../../shared/clock.js";
import type { BuildService } from "../builds/builds.service.js";
import type { HealthResponse } from "./health.schema.js";

// `app` FR-03: the repository's VERSION read once, when this process starts, so that it tells what runs, not what the
// checkout holds now; the same depth from src/ and dist/. Missing or not MAJOR.MINOR: null, never a failed start.
const version = readVersion(new URL("../../../../VERSION", import.meta.url));

export function readVersion(file: URL): string | null {
  try {
    const text = readFileSync(file, "utf8").trim();
    return /^\d+\.\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

// Public: no sign-in on this route.
export function healthRoutes({ clock, builds, phoneUrl }: { clock: Clock; builds: BuildService; phoneUrl: string | null }): Router {
  const router = Router();
  router.get("/health", (_req, res) => {
    const body: HealthResponse = { status: "ok", time: clock.now().toISOString(), version, built: builds.built(), phoneUrl };
    res.json(body);
  });
  return router;
}
