// sessions-live FR-146: whether a claude.ai artifact can show in a frame of Selo Ops. A browser cannot read why a
// cross-origin frame was refused (its load event fires on the error page too), so the API reads the page's headers.

const ARTIFACT_PATH = /^\/(code\/)?artifact\/[\w-]+\/?$/;
const TIMEOUT_MS = 5_000;

// Only a claude.ai artifact's address is ever fetched: the API never requests an address a message chose.
export function isArtifactUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.host === "claude.ai" && parsed.username === "" && ARTIFACT_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

// X-Frame-Options of any value, or a CSP frame-ancestors without `*`, refuses Selo Ops: its own origin is never the
// page's (`'self'` is claude.ai) nor one a third party would list.
export function isEmbeddable(headers: Headers): boolean {
  if (headers.get("x-frame-options") !== null) return false;
  const policies = (headers.get("content-security-policy") ?? "").split(",");
  for (const directive of policies.flatMap((policy) => policy.split(";"))) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (name?.toLowerCase() === "frame-ancestors" && !sources.includes("*")) return false;
  }
  return true;
}

export interface ArtifactService {
  isEmbeddable(url: string): Promise<boolean>;
}

export function createArtifactService({ fetch }: { fetch: typeof globalThis.fetch }): ArtifactService {
  return {
    async isEmbeddable(url) {
      try {
        // A redirect (a sign-in page) or an error answer is not the artifact: refused, the new tab offered.
        const res = await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
        return res.ok && isEmbeddable(res.headers);
      } catch {
        return false;
      }
    },
  };
}
