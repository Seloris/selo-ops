import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestContext } from "../setup.js";

// `desktop` FR-02: in « Build », the API serves the built interface on its own address.
describe("the built interface", () => {
  const INDEX = "<!doctype html><title>Selo Ops</title>";

  describe("with the folder", () => {
    let ctx: Awaited<ReturnType<typeof createTestContext>>;

    beforeAll(async () => {
      // Under a dot folder, as in a worktree's `.claude/worktrees/`.
      const webDir = join(mkdtempSync(join(tmpdir(), "selo-ops-web-")), ".claude", "dist");
      mkdirSync(webDir, { recursive: true });
      writeFileSync(join(webDir, "index.html"), INDEX);
      mkdirSync(join(webDir, "assets"));
      writeFileSync(join(webDir, "assets", "app.js"), "console.log(1);");
      ctx = await createTestContext({ webDir });
    });

    it("answers index.html at the root and on a client route", async () => {
      // Act
      const root = await request(ctx.app).get("/");
      const route = await request(ctx.app).get("/projects");

      // Assert
      expect(root.status).toBe(200);
      expect(root.text).toBe(INDEX);
      expect(route.status).toBe(200);
      expect(route.text).toBe(INDEX);
    });

    it("answers a file of the folder with itself", async () => {
      // Act
      const res = await request(ctx.app).get("/assets/app.js");

      // Assert
      expect(res.status).toBe(200);
      expect(res.text).toBe("console.log(1);");
    });

    it("routes the page's /api calls to the API, as the dev server's proxy does", async () => {
      // Act
      const res = await request(ctx.app).get("/api/health");

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ok");
    });

    it("leaves an unknown /v1 route a 404, never the page", async () => {
      // Act
      const direct = await request(ctx.app).get("/v1/nothing");
      const proxied = await request(ctx.app).get("/api/v1/nothing");

      // Assert
      expect(direct.status).toBe(404);
      expect(direct.text).not.toBe(INDEX);
      expect(proxied.status).toBe(404);
      expect(proxied.text).not.toBe(INDEX);
    });
  });

  describe("without the folder", () => {
    let ctx: Awaited<ReturnType<typeof createTestContext>>;

    beforeAll(async () => {
      ctx = await createTestContext();
    });

    it("answers / and /api with a 404, as before", async () => {
      // Act
      const root = await request(ctx.app).get("/");
      const proxied = await request(ctx.app).get("/api/health");

      // Assert
      expect(root.status).toBe(404);
      expect(proxied.status).toBe(404);
    });
  });
});
