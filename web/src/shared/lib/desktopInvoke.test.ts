import { afterEach, describe, expect, it, vi } from "vitest";
import { pickFolder } from "./desktopInvoke.ts";

const inApp = (invoke: () => Promise<unknown>) => vi.stubGlobal("window", { __TAURI__: { core: { invoke } } });

describe("pickFolder (desktop FR-14)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives none in a browser", async () => {
    expect(await pickFolder("C:\\WS")).toBeUndefined();
  });

  it("opens the app's picker at the folder given, and gives the one chosen", async () => {
    // Arrange
    const invoke = vi.fn(() => Promise.resolve("C:\\WS\\app"));
    inApp(invoke);
    // Act
    const chosen = await pickFolder("C:\\WS");
    // Assert
    expect(chosen).toBe("C:\\WS\\app");
    expect(invoke).toHaveBeenCalledWith("pick_folder", { start: "C:\\WS" });
  });

  it("tells a cancel from an app that has no picker", async () => {
    inApp(() => Promise.resolve(null));
    expect(await pickFolder("")).toBeNull();
    inApp(() => Promise.reject(new Error("Command pick_folder not found")));
    expect(await pickFolder("")).toBeUndefined();
  });
});
