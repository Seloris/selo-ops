import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { conversationMessageSchema, conversationQuerySchema, conversationSchema } from "../sessions/sessions.schema.js";
import { discussionParamsSchema } from "./question-sheets.schema.js";

// Apart from the sheet's contracts, which the sessions' import.

// sessions-live FR-171, `question-sheet` BR-11: a message of the person's carries their own text, its ids and its points, none
// when it was not written in the sheet; `unreadable`: why the conclusion it holds, left as text, could not be read.
export const sheetThreadSchema = conversationSchema
  .extend({
    messages: z.array(
      conversationMessageSchema.extend({ messageIds: z.array(z.string()), numbers: z.array(z.string()), unreadable: z.string().nullable() }).meta({ id: "SheetThreadMessage" }),
    ),
  })
  .meta({ id: "SheetThread" });

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/sessions/{id}/question-sheet/discussions/{discussionId}/conversation",
  summary: "A discussion's thread, paged as GET /v1/sessions/{id}/conversation, Selo Ops' frame and the conclusions read left out",
  request: { params: discussionParamsSchema, query: conversationQuerySchema },
  responses: {
    200: { description: "The messages, oldest first, or isAvailable false while its transcript cannot be read", content: { "application/json": { schema: sheetThreadSchema } } },
    400: problem("As GET /v1/sessions/{id}/conversation"),
    404: problem("No such sheet or discussion"),
  },
});
