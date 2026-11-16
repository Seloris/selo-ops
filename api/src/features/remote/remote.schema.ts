import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// `session` BR-32: the phone mode, one setting for the machine; `at` when it was turned on, null while off.
export const remoteSchema = z.object({ phone: z.boolean(), at: z.iso.datetime().nullable() }).meta({ id: "Remote" });

export const remoteBodySchema = z.object({ phone: z.boolean() });

export type Remote = z.infer<typeof remoteSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/remote",
  summary: "The phone mode, read from remote.json in the export's folder: off when the file is absent, unreadable or its phone not true",
  responses: { 200: { description: "The phone mode", content: { "application/json": { schema: remoteSchema } } } },
});

registry.registerPath({
  method: "put",
  path: "/v1/remote",
  summary: "Turn the phone mode on or off: remote.json written atomically, off written as phone false",
  request: { body: { content: { "application/json": { schema: remoteBodySchema } } } },
  responses: {
    200: { description: "The phone mode written", content: { "application/json": { schema: remoteSchema } } },
    400: { description: "phone is missing or no boolean", content: { "application/problem+json": { schema: problemDetailsSchema } } },
  },
});
