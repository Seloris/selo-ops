import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachmentSchema, MAX_ATTACHMENT_BYTES } from "../../src/features/attachments/attachments.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createTestContext } from "../setup.js";

// `session` BR-55: a file attached to a message, stored in Selo Ops' own folder (a temporary one here), its type read
// from its first bytes.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");

describe("/v1/attachments", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const upload = (content: Buffer, name?: string) => {
    const req = request(ctx.app).post("/v1/attachments").set("Content-Type", "application/octet-stream");
    return (name === undefined ? req : req.set("X-File-Name", encodeURIComponent(name))).send(content);
  };
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;

  describe("POST", () => {
    it.each([
      ["a PNG", PNG, "capture.png", "capture.png", true],
      ["a JPEG", JPEG, "photo.jpeg", "photo.jpeg", true],
      ["a GIF", GIF, "anim.gif", "anim.gif", true],
      ["a WebP", WEBP, "image.webp", "image.webp", true],
      ["a PDF", PDF, "facture d’octobre.pdf", "facture d’octobre.pdf", false],
    ])("stores %s in its own folder under the attachments folder", async (_label, content, name, stored, isImage) => {
      // Act
      const res = await upload(content, name);

      // Assert
      expect(res.status).toBe(201);
      const attachment = attachmentSchema.parse(res.body);
      expect(attachment).toMatchObject({ name: stored, isImage });
      expect(dirname(dirname(attachment.path))).toBe(ctx.attachmentsDir);
      expect(readFileSync(attachment.path).equals(content)).toBe(true);
    });

    it("names the file after its content's type, whatever its name says, and strips what a path or a reference cannot hold", async () => {
      // Act
      const res = await upload(PNG, "../dossier/cap]ture?.pdf");

      // Assert
      expect(res.status).toBe(201);
      expect(attachmentSchema.parse(res.body)).toMatchObject({ name: "cap_ture_.pdf.png", isImage: true });
    });

    it("returns 415 attachment_type_refused for a type other than the five", async () => {
      // Act
      const res = await upload(Buffer.from("PK\x03\x04 a zip archive", "latin1"), "archive.zip");

      // Assert
      expect(res.status).toBe(415);
      expect(codeOf(res)).toBe("attachment_type_refused");
    });

    it("returns 415 attachment_type_refused for a renamed file whose content is no image nor PDF", async () => {
      // Act
      const res = await upload(Buffer.from("just some text"), "photo.png");

      // Assert
      expect(res.status).toBe(415);
      expect(codeOf(res)).toBe("attachment_type_refused");
    });

    it("returns 413 payload_too_large for a file over 10 MB", async () => {
      // Act
      const res = await upload(Buffer.concat([PNG, Buffer.alloc(MAX_ATTACHMENT_BYTES)]), "huge.png");

      // Assert
      expect(res.status).toBe(413);
      expect(codeOf(res)).toBe("payload_too_large");
    });

    it("returns 400 attachment_empty for an empty body", async () => {
      // Act
      const res = await upload(Buffer.alloc(0), "empty.png");

      // Assert
      expect(res.status).toBe(400);
      expect(codeOf(res)).toBe("attachment_empty");
    });
  });

  describe("POST ?anyType=true (`ticket` BR-14)", () => {
    const uploadAny = (content: Buffer, name: string) =>
      request(ctx.app).post("/v1/attachments?anyType=true").set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(content);

    it("stores a file of any type under its own name, not an image, and serves it as a download", async () => {
      // Arrange
      const zip = Buffer.from("PK\x03\x04 a zip archive", "latin1");

      // Act
      const res = await uploadAny(zip, "logs.zip");
      const served = await request(ctx.app).get(`/v1/attachments/${attachmentSchema.parse(res.body).id}`).buffer(true);

      // Assert
      expect(res.status).toBe(201);
      expect(attachmentSchema.parse(res.body)).toMatchObject({ name: "logs.zip", isImage: false });
      expect(served.status).toBe(200);
      expect(served.headers["content-disposition"]).toBe("attachment; filename=logs.zip");
    });

    it("keeps an image's extension for its own content only, and still reads an image as one", async () => {
      // Act
      const fake = await uploadAny(Buffer.from("<script>alert(1)</script>"), "photo.png");
      const image = await uploadAny(PNG, "capture.png");

      // Assert
      expect(attachmentSchema.parse(fake.body)).toMatchObject({ name: "photo.png.bin", isImage: false });
      expect(attachmentSchema.parse(image.body)).toMatchObject({ name: "capture.png", isImage: true });
    });
  });

  describe("GET", () => {
    it("serves a held file with its content's type", async () => {
      // Arrange
      const { id } = attachmentSchema.parse((await upload(PDF, "facture.pdf")).body);

      // Act
      const res = await request(ctx.app).get(`/v1/attachments/${id}`).buffer(true);

      // Assert
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/^application\/pdf/);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-disposition"]).toBeUndefined();
    });

    it.each([["an unknown", "0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"], ["a malformed", "..%2F..%2Fsecret"]])("returns 404 for %s id", async (_label, id) => {
      // Act
      const res = await request(ctx.app).get(`/v1/attachments/${id}`);

      // Assert
      expect(res.status).toBe(404);
    });
  });
});
