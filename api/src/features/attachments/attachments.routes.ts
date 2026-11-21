import express, { Router } from "express";
import { ATTACHMENT_NAME_HEADER, MAX_ATTACHMENT_BYTES } from "./attachments.schema.js";
import type { AttachmentService } from "./attachments.service.js";

// Every type read as raw bytes: the service tells the type from the content.
const rawFile = express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES });

// Public, like the whole application (see app.ts); `app` FR-14 keeps foreign pages off the upload.
export function attachmentsRoutes({ attachments }: { attachments: AttachmentService }): Router {
  const router = Router();
  router.post("/v1/attachments", rawFile, (req, res) => {
    // A body another parser took (JSON) or none at all is no file.
    const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.status(201).json(attachments.store(content, req.get(ATTACHMENT_NAME_HEADER)));
  });
  router.get("/v1/attachments/:id", (req, res) => {
    // The stored name's extension is the content's type, no sniffing; dotfiles allowed for `.data` in the folder's own path.
    res.set("X-Content-Type-Options", "nosniff").sendFile(attachments.pathOf(req.params.id), { dotfiles: "allow" });
  });
  return router;
}
