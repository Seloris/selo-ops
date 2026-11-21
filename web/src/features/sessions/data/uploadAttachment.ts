import { api } from "../../../api/client.ts";
import type { Attachment } from "../ui/attachments.ts";
import { actionFailureOf } from "./actionFailure.ts";

// sessions-live FR-133, `session` BR-55: one file stored by Selo Ops as the raw body, its name encoded (a header carries
// Latin-1 only); a refusal rejects with the problem's code. No cache: the row holds what it returns.
export async function uploadAttachment(file: File): Promise<Attachment> {
  const { data, error } = await api.POST("/v1/attachments", {
    body: file as unknown as string,
    bodySerializer: (body) => body,
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
  });
  if (error !== undefined) throw actionFailureOf(error);
  return data;
}
