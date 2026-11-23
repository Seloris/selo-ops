import { basename } from "node:path";
import express, { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { ATTACHMENT_NAME_HEADER, attachmentUploadQuerySchema, MAX_ATTACHMENT_BYTES } from "./attachments.schema.js";
import { isInlineName, type AttachmentService } from "./attachments.service.js";

// Every type read as raw bytes: the service tells the type from the content.
const rawFile = express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES });
const upload = { query: attachmentUploadQuerySchema };

// Public, like the whole application (see app.ts); `app` FR-14 keeps foreign pages off the upload.
export function attachmentsRoutes({ attachments }: { attachments: AttachmentService }): Router {
  const router = Router();
  router.post("/v1/attachments", validate(upload), rawFile, (req, res) => {
    // A body another parser took (JSON) or none at all is no file.
    const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.status(201).json(attachments.store(content, req.get(ATTACHMENT_NAME_HEADER), inputOf<typeof upload>(res).query.anyType === "true"));
  });
  router.get("/v1/attachments/:id", (req, res) => {
    // The stored name's extension is the content's type, no sniffing; dotfiles allowed for `.data` in the folder's own path.
    // Any type but an image or a PDF is downloaded, so that a stored page or script never runs on this origin.
    const path = attachments.pathOf(req.params.id);
    res.set("X-Content-Type-Options", "nosniff");
    if (!isInlineName(basename(path))) res.attachment(basename(path));
    res.sendFile(path, { dotfiles: "allow" });
  });
  return router;
}
