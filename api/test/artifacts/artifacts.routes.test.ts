import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { artifactEmbedSchema } from "../../src/features/artifacts/artifacts.schema.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-146: the fake fetch stands for claude.ai, answering its current refusal by default.

const URL_OK = "https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN";

describe("GET /v1/artifacts/embed", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const read = async (url: string) => {
    const res = await request(ctx.app).get("/v1/artifacts/embed").query({ url });
    expect(res.status).toBe(200);
    return artifactEmbedSchema.parse(res.body);
  };

  it("says claude.ai refuses the frame, after one HEAD without redirect", async () => {
    // Act
    const embed = await read(URL_OK);

    // Assert
    expect(embed).toEqual({ isEmbeddable: false });
    expect(ctx.artifactFetches).toHaveLength(1);
    expect(ctx.artifactFetches[0]).toMatchObject({ url: URL_OK, init: { method: "HEAD", redirect: "manual" } });
  });

  it("says it can be embedded when the page allows any frame", async () => {
    // Arrange
    ctx.answerArtifact(() => Promise.resolve(new Response(null, { status: 200 })));

    // Act
    const embed = await read(URL_OK);

    // Assert
    expect(embed).toEqual({ isEmbeddable: true });
  });

  it.each([
    ["a redirect", () => Promise.resolve(new Response(null, { status: 302, headers: { location: "https://claude.ai/login" } }))],
    ["an error answer", () => Promise.resolve(new Response(null, { status: 500 }))],
    ["a network failure", () => Promise.reject(new TypeError("fetch failed"))],
  ])("reads %s as refused", async (_name, answer) => {
    // Arrange
    ctx.answerArtifact(answer);

    // Act
    const embed = await read(URL_OK);

    // Assert
    expect(embed).toEqual({ isEmbeddable: false });
  });

  it("returns 400 for an address that is not a claude.ai artifact, never fetched", async () => {
    // Act
    const res = await request(ctx.app).get("/v1/artifacts/embed").query({ url: "http://127.0.0.1:3900/api/health" });

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.artifactFetches).toHaveLength(0);
  });
});
