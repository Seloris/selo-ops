import { hostname } from "node:os";
import type { RequestHandler } from "express";
import { ForbiddenError } from "./errors.js";

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

// `app` FR-14: only the machine's own names and the listed ones, any port, so that a foreign page (DNS
// rebinding, a cross-site form) can neither read nor act on the sessions. The Host header itself, never
// X-Forwarded-Host: no `trust proxy`.
export function hostGuard(extraHosts: string[]): RequestHandler {
  const allowed = new Set(["localhost", "127.0.0.1", "[::1]", hostname(), ...extraHosts].map((host) => host.toLowerCase()));
  const isAllowed = (host: string | undefined) => host !== undefined && allowed.has(host);
  return (req, _res, next) => {
    if (!isAllowed(req.headers.host === undefined ? undefined : hostOf(`http://${req.headers.host}`))) throw new ForbiddenError("This host is not allowed");
    // No Origin: a client that is no browser. A browser sends one on every write.
    const origin = req.headers.origin;
    if (req.method !== "GET" && req.method !== "HEAD" && origin !== undefined && !isAllowed(hostOf(origin))) throw new ForbiddenError("This origin is not allowed");
    next();
  };
}

// `project` BR-66: what the person's click alone does, never an agent's request: an Origin, which `hostGuard` has checked.
export const requireOrigin: RequestHandler = (req, _res, next) => {
  if (req.headers.origin === undefined) throw new ForbiddenError("Only a page of Selo Ops may ask this");
  next();
};
