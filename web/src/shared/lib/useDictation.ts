import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { desktopInvoke } from "./desktopInvoke.ts";
import { DictationContext, dictationBlock, insertDictation, micFailure, type DictationBlock } from "./dictation.ts";

// app FR-19: a recording stops on its own after 10 minutes.
const MAX_RECORDING_MS = 10 * 60 * 1000;

export type DictationNote = DictationBlock | "micDenied" | "micMissing" | "micBlocked" | "whisperMissing" | "failed";
export type DictationPhase = "idle" | "recording" | "transcribing";

const noteOf = (error: unknown): DictationNote => {
  const code = error instanceof Error ? error.message : "";
  return code === "dictation_whisper_missing" ? "whisperMissing" : code === "dictation_not_configured" ? "noWhisper" : "failed";
};

// app FR-19, FR-20: records from the microphone, then puts the text heard into the field as if typed, so that the
// caller's onChange runs (setting `.value` alone does not). null outside the app shell.
export function useDictation(field: RefObject<HTMLTextAreaElement | null>) {
  const dictation = useContext(DictationContext);
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [startedAt, setStartedAt] = useState(0);
  const [note, setNote] = useState<DictationNote | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const isStarting = useRef(false);
  const isGone = useRef(false);

  // A field gone while it records releases the microphone, and nothing is sent.
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);

  if (dictation === null) return null;
  const block = dictationBlock({
    isSecure: window.isSecureContext,
    canRecord: typeof MediaRecorder !== "undefined" && navigator.mediaDevices !== undefined,
    hasWhisper: dictation.hasWhisper,
  });

  const insert = (text: string) => {
    const el = field.current;
    if (el === null) return;
    const next = insertDictation(el.value, el.selectionStart, el.selectionEnd, text, el.maxLength >= 0 ? el.maxLength : null);
    if (next.value !== el.value) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, next.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.focus();
    el.setSelectionRange(next.cursor, next.cursor);
  };

  const start = async () => {
    setNote(null);
    if (block !== null) {
      setNote(block);
      return;
    }
    if (isStarting.current) return;
    isStarting.current = true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      // `desktop` FR-13: in the app's window, Windows' own switch off names what to open; elsewhere, as before.
      const invoke = desktopInvoke();
      const isBlocked = invoke !== null && (await invoke("mic_blocked", {}).catch(() => false)) === true;
      setNote(isBlocked ? "micBlocked" : micFailure(error));
      return;
    } finally {
      isStarting.current = false;
    }
    let audio: AudioContext | null = null;
    const release = () => {
      for (const track of stream.getTracks()) track.stop();
      audio?.close().catch(() => undefined);
      setAnalyser(null);
    };
    // The field went while the browser asked for the microphone: released at once.
    if (isGone.current) {
      release();
      return;
    }
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream);
    } catch {
      release();
      setNote("failed");
      return;
    }
    const chunks: Blob[] = [];
    rec.ondataavailable = (event) => chunks.push(event.data);
    rec.onstop = () => {
      window.clearTimeout(timer);
      release();
      recorder.current = null;
      if (isGone.current) return;
      setPhase("transcribing");
      dictation
        .transcribe(new Blob(chunks, { type: rec.mimeType }))
        .then(insert, (error: unknown) => setNote(noteOf(error)))
        .finally(() => setPhase("idle"));
    };
    // A recorder that refuses to start (a track already ended) says so and frees the microphone, never silently.
    try {
      rec.start();
    } catch {
      release();
      setNote("failed");
      return;
    }
    // Set once started: onstop, which clears it, only fires later.
    const timer = window.setTimeout(() => rec.stop(), MAX_RECORDING_MS);
    recorder.current = rec;
    // The live level meter is extra: a browser without Web Audio records all the same.
    try {
      audio = new AudioContext();
      // Created after the microphone prompt, it may start suspended: its bars would stay flat.
      audio.resume().catch(() => undefined);
      const node = audio.createAnalyser();
      node.fftSize = 512;
      audio.createMediaStreamSource(stream).connect(node);
      setAnalyser(node);
    } catch {
      audio?.close().catch(() => undefined);
      audio = null;
    }
    setStartedAt(Date.now());
    setPhase("recording");
  };

  const toggle = () => {
    if (phase === "recording") recorder.current?.stop();
    // No unhandled rejection: every step of start() catches its own failure, this is the last guard.
    else if (phase === "idle") start().catch(() => setNote("failed"));
  };

  return { phase, startedAt, analyser, note, isBlocked: block !== null, toggle };
}
