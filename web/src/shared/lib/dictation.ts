import { createContext } from "react";

// app FR-19: what the shared text field needs to dictate, given once by the app shell; null outside it (no button).
export interface Dictation {
  // `settings` BR-07: whether the program and the model of « Dictée » are both set.
  hasWhisper: boolean;
  // The text heard; rejects with the API's problem code as its message (`dictation_whisper_missing`, …), "" when none.
  transcribe(audio: Blob): Promise<string>;
}

export const DictationContext = createContext<Dictation | null>(null);

export type DictationBlock = "insecure" | "noWhisper";

// app FR-20: why dictation cannot run here, null when it can; the browser's limits first, a model cannot lift them.
export function dictationBlock({ isSecure, canRecord, hasWhisper }: { isSecure: boolean; canRecord: boolean; hasWhisper: boolean }): DictationBlock | null {
  if (!isSecure || !canRecord) return "insecure";
  return hasWhisper ? null : "noWhisper";
}

// app FR-20: a microphone that cannot open, missing (no audio input) or refused (denied, busy, any other reason).
export const micFailure = (error: unknown): "micMissing" | "micDenied" =>
  error instanceof DOMException && error.name === "NotFoundError" ? "micMissing" : "micDenied";

// app FR-19: the text heard put in place of the selection, a space before it after a word, cut to the field's limit
// (null: none); the cursor goes after it.
export function insertDictation(value: string, start: number, end: number, text: string, maxLength: number | null): { value: string; cursor: number } {
  const heard = text.trim();
  if (heard === "") return { value, cursor: end };
  const before = value.slice(0, start);
  const after = value.slice(end);
  const spaced = before === "" || /\s$/.test(before) ? heard : ` ${heard}`;
  const room = maxLength === null ? spaced.length : Math.max(0, maxLength - before.length - after.length);
  const inserted = spaced.slice(0, room);
  return { value: before + inserted + after, cursor: before.length + inserted.length };
}
