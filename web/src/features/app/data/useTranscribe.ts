import { useMemo } from "react";
import { api, type ProblemDetails } from "../../../api/client.ts";
import type { Dictation } from "../../../shared/lib/dictation.ts";
import { encodeWav } from "../../../shared/lib/wav.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";

// What whisper.cpp reads: 16 kHz, one channel.
const SAMPLE_RATE = 16000;

// app FR-19: the recording decoded by the browser (webm, mp4, ogg), resampled to 16 kHz mono; a recording with no
// sound to decode rejects, as a failed transcription.
async function wavOf(audio: Blob): Promise<Blob> {
  const decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await audio.arrayBuffer());
  // decodeAudioData already resampled it to the context's rate.
  const { length } = decoded;
  if (length === 0) throw new Error("");
  const mono = new OfflineAudioContext(1, length, SAMPLE_RATE);
  const source = mono.createBufferSource();
  source.buffer = decoded;
  source.connect(mono.destination);
  source.start();
  const rendered = await mono.startRendering();
  return new Blob([encodeWav(rendered.getChannelData(0), SAMPLE_RATE)], { type: "audio/wav" });
}

// app FR-19: the WAV as the raw body; a failure rejects with the problem's code.
async function transcribe(audio: Blob): Promise<string> {
  const wav = await wavOf(audio);
  const { data, error } = await api.POST("/v1/transcribe", {
    body: wav as unknown as string,
    bodySerializer: (body) => body,
    headers: { "Content-Type": "audio/wav" },
  });
  if (error !== undefined) throw new Error((error as Partial<ProblemDetails> | undefined)?.code ?? "");
  return data.text;
}

// app FR-19, FR-20: what the shared text field dictates with; whether both Whisper paths are set comes from the
// settings the sessions page already reads (`settings` BR-07), read again on focus and after a save.
export function useTranscribe(): Dictation {
  const seloOps = useCliLaunchQuery().data?.seloOps;
  const hasWhisper = typeof seloOps?.whisperProgram === "string" && typeof seloOps.whisperModel === "string";
  return useMemo(() => ({ hasWhisper, transcribe }), [hasWhisper]);
}
