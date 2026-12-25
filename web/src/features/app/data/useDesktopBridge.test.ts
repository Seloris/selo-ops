import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CHOICE } from "../../../shared/lib/flags.ts";
import type { Session, SessionState } from "../../sessions/data/sessionView.ts";

// No DOM here: React's two hooks the bridge uses, reduced to their contract (an effect runs again when a dependency changed).
const react = vi.hoisted(() => {
  let slots: unknown[] = [];
  let next = 0;
  return {
    render: (hook: () => void) => {
      next = 0;
      hook();
    },
    reset: () => (slots = []),
    useRef: <T,>(value: T) => (slots[next++] ??= { current: value }) as { current: T },
    useEffect: (effect: () => void, deps: unknown[]) => {
      const before = slots[next] as unknown[] | undefined;
      slots[next++] = deps;
      if (before === undefined || deps.some((dep, i) => !Object.is(dep, before[i]))) effect();
    },
  };
});
const read = vi.hoisted(() => ({ current: { data: undefined as unknown, dataUpdatedAt: 0 } }));

vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useRef: react.useRef, useEffect: react.useEffect }));
vi.mock("../../sessions/data/useSessionsQuery.ts", () => ({ useSessionsQuery: () => read.current }));

const list = (state: SessionState) => ({ projects: [], sessions: [{ id: "a", state, isClosed: false, isArchived: false, review: null, quotaWait: null, instanceWait: null } as unknown as Session] });

describe("useDesktopBridge", () => {
  const invoke = vi.fn<(command: string) => Promise<void>>(() => Promise.resolve());
  const sent = (command: string) => invoke.mock.calls.filter(([name]) => name === command).length;
  let renderBridge: () => void;

  beforeEach(async () => {
    react.reset();
    invoke.mockClear();
    vi.resetModules();
    vi.stubGlobal("window", { __TAURI__: { core: { invoke } } });
    const { useDesktopBridge } = await import("./useDesktopBridge.ts");
    renderBridge = () => react.render(() => useDesktopBridge(EMPTY_CHOICE, "working"));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks to stay awake again on a second identical read, the badge sent once (`desktop` BR-07)", () => {
    // Arrange: a read that changed nothing gives the same list object, only its time moves.
    const data = list("working");

    // Act
    read.current = { data, dataUpdatedAt: 1 };
    renderBridge();
    read.current = { data, dataUpdatedAt: 2 };
    renderBridge();

    // Assert
    expect(sent("keep_awake")).toBe(2);
    expect(sent("set_badge")).toBe(1);
  });

  it("asks nothing on a render without a new read, so that a list no longer read lets Windows sleep", () => {
    // Arrange
    read.current = { data: list("working"), dataUpdatedAt: 1 };

    // Act
    renderBridge();
    renderBridge();

    // Assert
    expect(sent("keep_awake")).toBe(1);
  });

  it("asks nothing before the first read, nor while no session works", () => {
    // Act
    read.current = { data: undefined, dataUpdatedAt: 0 };
    renderBridge();
    read.current = { data: list("turn-ended"), dataUpdatedAt: 1 };
    renderBridge();

    // Assert
    expect(sent("keep_awake")).toBe(0);
  });
});
