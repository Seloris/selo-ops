import { readdir, readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import express, { type RequestHandler, Router } from "express";
import { NotFoundError } from "./errors.js";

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
  // `desktop` BR-04: a built file's name changes with its content, so a phone keeps it a year; sent whole, so that
  // `compressText` packs it. Looked up among the folder's names: nothing outside it is ever read.
  const assets = join(root, "assets");
  router.get("/assets/:file", async (req, res, next) => {
    const { file } = req.params;
    const names = await readdir(assets).catch((): string[] => []);
    const body = names.includes(file) ? await readFile(join(assets, file)).catch(() => null) : null;
    if (body === null) return next();
    res.type(extname(file)).set("Cache-Control", "public, max-age=31536000, immutable").send(body);
  });
  // Never the page in place of a missing one: it would break the script that asked for it, and a phone could keep it.
  router.use("/assets", (req) => {
    throw new NotFoundError("Built file", req.path);
  });
  // The rest, `index.html` first, is checked again on each load: it names the files of the version built last.
  router.use(express.static(root, { setHeaders: (res) => res.setHeader("Cache-Control", "no-cache") }));
  // Relative to `root`: an absolute path through a dot folder (a worktree's `.claude/`) would be refused as a dotfile.
  router.get(/^(?!\/v1(\/|$)).*/, (_req, res) => res.set("Cache-Control", "no-cache").sendFile("index.html", { root }));
  return router;
}
