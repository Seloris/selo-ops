import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// `session` BR-55: 10 MB at most each, 5 at most per message.
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;
// The file's name, encodeURIComponent'd: a header carries Latin-1 only.
export const ATTACHMENT_NAME_HEADER = "x-file-name";

export const attachmentSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    isImage: z.boolean(),
    // Absolute, on this machine: what the message's reference names.
    path: z.string(),
  })
  .meta({ id: "Attachment" });
export type Attachment = z.infer<typeof attachmentSchema>;

// A reply's or a launch's attached files, by the ids their upload gave.
export const attachmentIdsSchema = z.array(z.uuid()).max(MAX_ATTACHMENTS);

// `ticket` BR-14: `anyType=true` takes a ticket's file of any type.
export const attachmentUploadQuerySchema = z.object({ anyType: z.literal("true").optional() });

// A ticket's file, as the ticket keeps it (`ticket` BR-14): no path, its reference read again at its launch.
export const attachedFileSchema = z.object({ id: z.uuid(), name: z.string(), isImage: z.boolean() }).meta({ id: "AttachedFile" });
export type AttachedFile = z.infer<typeof attachedFileSchema>;

// Any string: a malformed id is a file Selo Ops does not hold (404), not a bad request.
export const attachmentParamsSchema = z.object({ id: z.string() });

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "post",
  path: "/v1/attachments",
  summary: "Store one file attached to a message (`session` BR-55): a PNG, JPEG, WebP or GIF image or a PDF, read from its content; with anyType=true, a ticket's file of any type (`ticket` BR-14)",
  request: {
    query: attachmentUploadQuerySchema,
    headers: z.object({ [ATTACHMENT_NAME_HEADER]: z.string().optional().meta({ description: "The file's name, encodeURIComponent'd" }) }),
    body: { content: { "application/octet-stream": { schema: z.string().meta({ format: "binary" }) } } },
  },
  responses: {
    201: { description: "The file stored", content: { "application/json": { schema: attachmentSchema } } },
    400: problem("An empty body (attachment_empty)"),
    413: problem("A file over 10 MB (payload_too_large)"),
    415: problem("Without anyType, content that is no PNG, JPEG, WebP, GIF nor PDF, whatever its name (attachment_type_refused)"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/attachments/{id}",
  summary: "Serve a file attached to a message",
  request: { params: attachmentParamsSchema },
  responses: {
    200: { description: "The file, its type from its content; any type but an image or a PDF as a download", content: { "application/octet-stream": { schema: z.string().meta({ format: "binary" }) } } },
    404: problem("No file of that id"),
  },
});
