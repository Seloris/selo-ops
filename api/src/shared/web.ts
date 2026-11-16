import { resolve } from "node:path";
import express, { type RequestHandler, Router } from "express";

// `desktop` FR-02: the page calls `/api/...`, which the dev server's proxy strips; served here, the API strips it itself.
export const stripApiPrefix: RequestHandler = (req, _res, next) => {
  if (req.url === "/api" || req.url.startsWith("/api/") || req.url.startsWith("/api?")) req.url = req.url.slice(4) || "/";
  next();
};

// `desktop` FR-02: the built interface's files, and its index.html for any other GET outside the API's routes,
// so that a client route reloaded in the window still opens; an unknown /v1 route stays the API's 404.
export function webRoutes(webDir: string): Router {
  const root = resolve(webDir);
  const router = Router();
  router.use(express.static(root));
  // Relative to `root`: an absolute path through a dot folder (a worktree's `.claude/`) would be refused as a dotfile.
  router.get(/^(?!\/v1(\/|$)).*/, (_req, res) => res.sendFile("index.html", { root }));
  return router;
}
