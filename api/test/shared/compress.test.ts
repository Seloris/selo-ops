import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { compressText } from "../../src/shared/compress.js";

const LONG = { text: "une session ".repeat(500) };

function app() {
  const app = express();
  app.use(compressText);
  app.get("/json", (_req, res) => void res.json(LONG));
  app.get("/small", (_req, res) => void res.json({ ok: true }));
  app.get("/image", (_req, res) => void res.type("png").send(Buffer.alloc(5000)));
  app.get("/document", (_req, res) => void res.type("docx").send(Buffer.alloc(5000)));
  app.get("/packed", (_req, res) => void res.set("Content-Encoding", "identity").type("txt").send(LONG.text));
  app.get("/stream", (_req, res) => {
    res.type("text/event-stream");
    res.write(LONG.text);
    res.end(LONG.text);
  });
  return app;
}

describe("compressText", () => {
  it("compresses a JSON answer for a client that takes gzip, its content unchanged", async () => {
    // Act
    const res = await request(app()).get("/json");

    // Assert
    expect(res.headers["content-encoding"]).toBe("gzip");
    expect(Number(res.headers["content-length"])).toBeLessThan(JSON.stringify(LONG).length / 10);
    expect(res.headers.vary).toBe("Accept-Encoding");
    expect(res.body).toEqual(LONG);
  });

  it.each(["identity", "gzip;q=0", ""])("leaves it as it is for a client that takes « %s »", async (accepted) => {
    // Act
    const res = await request(app()).get("/json").set("Accept-Encoding", accepted);

    // Assert
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.headers.vary).toBe("Accept-Encoding");
    expect(res.body).toEqual(LONG);
  });

  it.each(["/small", "/image", "/document"])("leaves %s alone: too short, or no text", async (path) => {
    // Act
    const res = await request(app()).get(path);

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-encoding"]).toBeUndefined();
  });

  it("leaves an answer that names its own encoding alone", async () => {
    // Act
    const res = await request(app()).get("/packed");

    // Assert
    expect(res.headers["content-encoding"]).toBe("identity");
    expect(res.text).toBe(LONG.text);
  });

  it("never compresses a streamed answer", async () => {
    // Act
    const res = await request(app()).get("/stream").buffer(true).parse((stream, done) => {
      let text = "";
      stream.on("data", (chunk: Buffer) => (text += chunk.toString()));
      stream.on("end", () => done(null, text));
    });

    // Assert
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.body).toBe(LONG.text + LONG.text);
  });

  it("answers a 304 with no body to a client that holds the same answer, compressed", async () => {
    // Arrange
    const first = await request(app()).get("/json");

    // Act
    const again = await request(app()).get("/json").set("If-None-Match", first.headers.etag ?? "");

    // Assert
    expect(again.status).toBe(304);
    expect(again.headers["content-encoding"]).toBeUndefined();
    expect(again.text).toBe("");
  });

  it("answers a HEAD with no body", async () => {
    // Act
    const res = await request(app()).head("/json");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-encoding"]).toBeUndefined();
  });
});
