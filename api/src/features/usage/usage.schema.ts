import { z } from "zod";
import { registry } from "../../shared/openapi.js";

// sessions-live FR-104: one usage window of the account, its used share in percent and when it resets (null when
// Claude gives no reset time, a window with nothing used yet).
export const usageQuotaSchema = z.object({ utilization: z.number().min(0), resetsAt: z.iso.datetime().nullable() }).meta({ id: "UsageQuota" });

// sessions-live FR-104: the 5-hour window and the weekly one; a window Claude's answer does not give reads null, both
// null when the quotas are unavailable (no sign-in, an expired token, Claude unreachable or answering another shape).
export const usageQuotasSchema = z.object({ fiveHour: usageQuotaSchema.nullable(), sevenDay: usageQuotaSchema.nullable() }).meta({ id: "UsageQuotas" });

// `session` BR-68: the window at or above « Seuil de quota » (`settings` BR-19) that holds Selo Ops' own starts, its
// used share and when it resets; the one resetting last when both are.
export const quotaHoldSchema = z
  .object({ window: z.enum(["fiveHour", "sevenDay"]), utilization: z.number().min(0), resetsAt: z.iso.datetime().nullable() })
  .meta({ id: "QuotaHold" });

export const usageAnswerSchema = usageQuotasSchema.extend({ hold: quotaHoldSchema.nullable() }).meta({ id: "UsageAnswer" });

export type UsageQuota = z.infer<typeof usageQuotaSchema>;
export type UsageQuotas = z.infer<typeof usageQuotasSchema>;
export type QuotaHold = z.infer<typeof quotaHoldSchema>;
export type UsageAnswer = z.infer<typeof usageAnswerSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/usage",
  summary: "The account's Claude usage quotas, the 5-hour and the weekly window, read from Claude at most once every 5 minutes; while unavailable, the last quotas read, a window past its reset time null; both null when none has been read; and the window holding Selo Ops' own starts (`session` BR-68), null when none does",
  responses: { 200: { description: "The usage quotas", content: { "application/json": { schema: usageAnswerSchema } } } },
});
