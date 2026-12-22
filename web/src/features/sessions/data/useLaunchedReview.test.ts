import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api/client.ts";
import { parsePending, pendingKey } from "../ui/guidedView.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { launchReview } from "./useLaunchedReview.ts";

describe("launchReview (sessions-live FR-245, FR-246)", () => {
  const edits = { "a.ts": { hash: "h", content: "mine", isKept: false } };
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } });
    writeStored(pendingKey("s"), edits);
    writeStored(pendingKey("other"), edits);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const answer = (error: unknown) => vi.spyOn(api, "PUT").mockResolvedValue({ error, response: { status: error === undefined ? 202 : 409 } } as never);

  it("drops the edits a former review left pending in this browser, as « Réessayer » says, that session's alone", async () => {
    answer(undefined);
    await launchReview({ id: "s", runId: "s:1" });
    expect(parsePending(readStored(pendingKey("s")))).toEqual({});
    expect(parsePending(readStored(pendingKey("other")))).toEqual(edits);
  });

  it("keeps them when the launch is refused", async () => {
    answer({ code: "guided_launch_blocked", detail: "landing" });
    await expect(launchReview({ id: "s", runId: "s:1" })).rejects.toThrow();
    expect(parsePending(readStored(pendingKey("s")))).toEqual(edits);
  });
});
