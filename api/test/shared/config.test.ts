import { describe, expect, it } from "vitest";
import { readConfig } from "../../src/config.js";

describe("readConfig", () => {
  it("listens on the loopback address by default", () => {
    // Act
    const config = readConfig({});

    // Assert
    expect(config.API_HOST).toBe("127.0.0.1");
  });

  it("takes the address from API_HOST", () => {
    // Act
    const config = readConfig({ API_HOST: "0.0.0.0" });

    // Assert
    expect(config.API_HOST).toBe("0.0.0.0");
  });

  it("adds the hosts of SELO_OPS_ALLOWED_HOSTS, comma-separated, to none by default", () => {
    // Act
    const byDefault = readConfig({});
    const listed = readConfig({ SELO_OPS_ALLOWED_HOSTS: " machine.tailnet.ts.net, ,other.ts.net " });

    // Assert
    expect(byDefault.allowedHosts).toEqual([]);
    expect(listed.allowedHosts).toEqual(["machine.tailnet.ts.net", "other.ts.net"]);
  });

  // `desktop` BR-04: the phone's port, the desktop app's « Build » alone.
  it("has no second port unless PHONE_PORT gives one", () => {
    // Act
    const byDefault = readConfig({});
    const given = readConfig({ PHONE_PORT: "4901" });

    // Assert
    expect(byDefault.PHONE_PORT).toBeUndefined();
    expect(given.PHONE_PORT).toBe(4901);
  });

  it("starts `claude` from the PATH unless CLAUDE_BIN names the executable", () => {
    // Act
    const byDefault = readConfig({});
    const named = readConfig({ CLAUDE_BIN: "C:/tools/claude.exe" });

    // Assert
    expect(byDefault.CLAUDE_BIN).toBe("claude");
    expect(named.CLAUDE_BIN).toBe("C:/tools/claude.exe");
  });
});
