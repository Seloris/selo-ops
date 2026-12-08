import { z } from "zod";
import { registry } from "../../shared/openapi.js";

// `settings` BR-06: no limit of Selo Ops' own, so remote.json asks for the longest wait the selo-feed hook accepts (30 to 86370 s with selo-feed 3.8; an older plugin reads it as 570).
export const WAIT_SECONDS = 86370;

// `session` BR-32: the phone mode, one setting for the machine; `at` when it was turned on, null while off.
export const remoteSchema = z.object({ phone: z.boolean(), at: z.iso.datetime().nullable() }).meta({ id: "Remote" });

export type Remote = z.infer<typeof remoteSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/remote",
  summary: "The phone mode, read from remote.json in the export's folder: off when the file is absent, unreadable or its phone not true",
  responses: { 200: { description: "The phone mode", content: { "application/json": { schema: remoteSchema } } } },
});
