import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";

export type Attachment = components["schemas"]["Attachment"];

// `session` BR-55: 10 MB at most each, 5 at most per message; the picker offers these types, the API tells the type
// from the content, whatever the name.
export const ATTACH_BYTES = 10 * 1024 * 1024;
export const ATTACH_MAX = 5;
export const ATTACH_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf";

export const attachmentUrl = (id: string) => `/api/v1/attachments/${encodeURIComponent(id)}`;

// `session` BR-55: the files added kept within the size and the count, the first refusal worded; the type is the API's
// to refuse (a renamed file is read from its content). `tooMany`: the count's refusal, a ticket's own (`ticket` BR-14).
export function pickFiles<T extends { size: number }>(held: number, files: readonly T[], tooMany = t("sessions.attach.tooMany")): { accepted: T[]; refusal: string | null } {
  const accepted: T[] = [];
  let refusal: string | null = null;
  for (const file of files) {
    const reason = file.size > ATTACH_BYTES ? t("sessions.attach.tooHeavy") : held + accepted.length >= ATTACH_MAX ? tooMany : null;
    if (reason === null) accepted.push(file);
    else refusal ??= reason;
  }
  return { accepted, refusal };
}

// `session` BR-55: an upload refused by the API, in the page's words.
export function uploadRefusal(code: string | null): string {
  if (code === "attachment_type_refused") return t("sessions.attach.typeRefused");
  if (code === "payload_too_large") return t("sessions.attach.tooHeavy");
  return t("sessions.attach.failed");
}

// sessions-live FR-133: one file of the row, `attachment` once Selo Ops stored it.
export interface AttachedFile {
  key: string;
  name: string;
  attachment: Attachment | null;
}
export interface AttachmentsState {
  files: AttachedFile[];
  refusal: string | null;
}
export type AttachmentsAction =
  | { type: "add"; files: { key: string; name: string }[]; refusal: string | null }
  | { type: "stored"; key: string; attachment: Attachment }
  | { type: "failed"; key: string; refusal: string }
  | { type: "remove"; key: string }
  | { type: "clear" };

export const NO_ATTACHMENTS: AttachmentsState = { files: [], refusal: null };

// sessions-live FR-133: added files wait for their upload; one refused leaves with its reason, the others kept; a file
// removed meanwhile ignores its upload's answer; a message sent clears them all.
export function attachmentsReducer(state: AttachmentsState, action: AttachmentsAction): AttachmentsState {
  switch (action.type) {
    case "add":
      return { files: [...state.files, ...action.files.map((f) => ({ ...f, attachment: null }))], refusal: action.refusal };
    case "stored":
      return { ...state, files: state.files.map((f) => (f.key === action.key ? { ...f, attachment: action.attachment } : f)) };
    case "failed":
      return { files: state.files.filter((f) => f.key !== action.key), refusal: action.refusal };
    case "remove":
      return { ...state, files: state.files.filter((f) => f.key !== action.key) };
    case "clear":
      return NO_ATTACHMENTS;
  }
}

const stored = (files: readonly AttachedFile[]) => files.flatMap((f) => (f.attachment === null ? [] : [f.attachment]));
export const isStoring = (files: readonly AttachedFile[]) => files.some((f) => f.attachment === null);
export const readyIds = (files: readonly AttachedFile[]) => stored(files).map((a) => a.id);
export const readyPaths = (files: readonly AttachedFile[]) => stored(files).map((a) => a.path);
