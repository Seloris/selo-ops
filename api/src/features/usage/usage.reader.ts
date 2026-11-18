import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import type { UsageQuota, UsageQuotas } from "./usage.schema.js";

// Reads the account's usage quotas (sessions-live FR-104): Claude's OAuth usage endpoint in the server, a fake in the
// tests and the demo. Never throws: anything that goes wrong reads as unavailable.
export interface UsageReader {
  read(): Promise<UsageQuotas>;
}

const UNAVAILABLE: UsageQuotas = { fiveHour: null, sevenDay: null };

// Undocumented endpoint, the one Claude Code's own /usage reads.
export const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const TIMEOUT_MS = 10_000;

const credentialsSchema = z.object({ claudeAiOauth: z.object({ accessToken: z.string().min(1), expiresAt: z.number().optional() }) });
// Lenient: only the two windows are read, each on its own; anything else in the answer is ignored.
const windowSchema = z.object({ utilization: z.number().finite().min(0), resets_at: z.string().nullable().optional() });

function quotaOf(raw: unknown): UsageQuota | null {
  const parsed = windowSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { utilization, resets_at } = parsed.data;
  if (resets_at === null || resets_at === undefined) return { utilization, resetsAt: null };
  const at = new Date(resets_at);
  return Number.isNaN(at.getTime()) ? null : { utilization, resetsAt: at.toISOString() };
}

// Read-only on the person's sign-in: the credentials file is read again on each call, the token never kept, never
// refreshed, never written, never logged nor returned.
export function createClaudeUsageReader({ readCredentials, fetch, clock }: { readCredentials: () => string; fetch: typeof globalThis.fetch; clock: Clock }): UsageReader {
  return {
    async read() {
      try {
        const credentials = credentialsSchema.safeParse(JSON.parse(readCredentials()));
        if (!credentials.success) return UNAVAILABLE;
        const { accessToken, expiresAt } = credentials.data.claudeAiOauth;
        // Claude Code refreshes an expired token itself; Selo Ops waits for it.
        if (expiresAt !== undefined && expiresAt <= clock.now().getTime()) return UNAVAILABLE;
        const res = await fetch(USAGE_URL, {
          headers: { Authorization: `Bearer ${accessToken}`, "anthropic-beta": "oauth-2025-04-20" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) return UNAVAILABLE;
        const body: unknown = await res.json();
        if (typeof body !== "object" || body === null) return UNAVAILABLE;
        const { five_hour, seven_day } = body as Record<string, unknown>;
        return { fiveHour: quotaOf(five_hour), sevenDay: quotaOf(seven_day) };
      } catch {
        // A missing or unreadable file, a network error, a timeout, a body that is not JSON: no message, it could hold the token.
        return UNAVAILABLE;
      }
    },
  };
}
