import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { AppError, NotFoundError } from "../../shared/errors.js";
import type { Attachment } from "./attachments.schema.js";

// `session` BR-55: the accepted types, told by their first bytes, never by the name; each gives the stored name's extension.
const SIGNATURES: { ext: string; matches: (b: Buffer) => boolean }[] = [
  { ext: ".png", matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: ".jpg", matches: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  { ext: ".gif", matches: (b) => ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("latin1")) },
  { ext: ".webp", matches: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  { ext: ".pdf", matches: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
];
const SAME_EXT: Record<string, string[]> = { ".jpg": [".jpg", ".jpeg"] };
const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".gif", ".webp"];
// `ticket` BR-14: the extensions only content of their type keeps, so that a stored name's extension stays its content's type.
const TYPED_EXTS = [...IMAGE_EXTS, ".pdf"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_MAX = 100;

// No path, no character Windows refuses, no « ] » (it would end the reference), no leading dot, no trailing dot or space;
// the extension of the type the content gave; a file of any other type (`ticket` BR-14, `ext` null) keeps its own, `.bin`
// added to one only a typed content keeps.
function storedNameOf(raw: string, ext: string | null): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"|?*[\]]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, NAME_MAX);
  const named = base === "" ? "file" : base;
  if (ext === null) return TYPED_EXTS.includes(extname(named).toLowerCase()) ? `${named}.bin` : named;
  return (SAME_EXT[ext] ?? [ext]).includes(extname(named).toLowerCase()) ? named : `${named}${ext}`;
}

export const isImageName = (name: string) => IMAGE_EXTS.includes(extname(name).toLowerCase());
// Served inline: an image or a PDF; any other type is downloaded.
export const isInlineName = (name: string) => TYPED_EXTS.includes(extname(name).toLowerCase());

// What a message carries for Claude to read the file with its Read tool, never the content.
const referenceOf = (path: string) => `[attached: ${path}]`;

export function createAttachmentService({ dir }: { dir: string }) {
  // The file of a held id; a malformed or unknown one is a file Selo Ops does not hold.
  const fileOf = (id: string): { path: string; name: string } | null => {
    if (!UUID.test(id)) return null;
    const folder = join(dir, id.toLowerCase());
    if (!existsSync(folder)) return null;
    const name = readdirSync(folder)[0];
    return name === undefined ? null : { path: join(folder, name), name };
  };

  return {
    // `isAnyType`: a ticket's file, of any type (`ticket` BR-14); a message's is an image or a PDF.
    store(content: Buffer, rawName: string | undefined, isAnyType = false): Attachment {
      if (content.length === 0) throw new AppError(400, "attachment_empty", "The file is empty");
      const type = SIGNATURES.find((s) => s.matches(content));
      if (type === undefined && !isAnyType) throw new AppError(415, "attachment_type_refused", "Only PNG, JPEG, WebP or GIF images and PDF");
      let name = rawName ?? "";
      try {
        name = decodeURIComponent(name);
      } catch {
        // kept as sent: only a malformed escape fails
      }
      const id = randomUUID();
      const stored = storedNameOf(name, type?.ext ?? null);
      const folder = join(dir, id);
      mkdirSync(folder, { recursive: true });
      const path = join(folder, stored);
      writeFileSync(path, content);
      return { id, name: stored, isImage: type !== undefined && type.ext !== ".pdf", path };
    },

    // The path to serve, a 404 when Selo Ops does not hold it.
    pathOf(id: string): string {
      const file = fileOf(id);
      if (file === null) throw new NotFoundError("Attachment", id);
      return file.path;
    },

    // `ticket` BR-14: each held id's name and kind, in order, once; one Selo Ops does not hold is refused.
    describe(ids: string[]): { id: string; name: string; isImage: boolean }[] {
      return [...new Set(ids)].map((id) => {
        const file = fileOf(id);
        if (file === null) throw new AppError(400, "attachment_unknown", `No attached file ${id}`);
        return { id: id.toLowerCase(), name: file.name, isImage: isImageName(file.name) };
      });
    },

    // `session` BR-55: each id's reference, in order; one Selo Ops no longer holds refuses the message.
    referencesOf(ids: string[]): string[] {
      return [...new Set(ids)].map((id) => {
        const file = fileOf(id);
        if (file === null) throw new AppError(400, "attachment_unknown", `No attached file ${id}`);
        return referenceOf(file.path);
      });
    },
  };
}

export type AttachmentService = ReturnType<typeof createAttachmentService>;
