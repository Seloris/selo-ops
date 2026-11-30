// app FR-32, FR-33: the built-in sounds, synthesised with the Web Audio API: no audio file, no dependency.

import type { components } from "../../api/schema.d.ts";

export type SoundSettings = components["schemas"]["SoundSettings"];
export type SoundId = SoundSettings["waiting"]["sound"];
export const SOUND_IDS: SoundId[] = ["chime", "bell", "pop", "ding", "alert", "low"];

// One note: its frequency (Hz), start and length (s), wave and relative level.
type Note = [freq: number, at: number, length: number, wave: OscillatorType, level?: number];

const NOTES: Record<SoundId, Note[]> = {
  chime: [
    [1318.5, 0, 0.6, "sine"],
    [1975.5, 0.12, 0.8, "sine"],
  ],
  bell: [
    [880, 0, 1.4, "sine"],
    [2217, 0, 0.7, "sine", 0.3],
  ],
  pop: [
    [660, 0, 0.09, "sine"],
    [990, 0.07, 0.12, "sine"],
  ],
  ding: [[1046.5, 0, 0.5, "triangle"]],
  // The insistent one: three rising pairs.
  alert: [0, 0.3, 0.6].flatMap((at): Note[] => [
    [880, at, 0.11, "square", 0.35],
    [1174.7, at + 0.12, 0.11, "square", 0.35],
  ]),
  low: [
    [220, 0, 0.5, "triangle"],
    [164.8, 0.25, 0.8, "triangle"],
  ],
};

let context: AudioContext | null = null;
const contextOf = () => (context ??= new AudioContext());

// A page's audio stays suspended until a gesture on it (the browsers' autoplay rule): the first click or key resumes it.
export function unlockSoundsOnGesture() {
  const unlock = () => void contextOf().resume().catch(() => undefined);
  window.addEventListener("pointerdown", unlock, { once: true, capture: true });
  window.addEventListener("keydown", unlock, { once: true, capture: true });
}

// `volume` from 0 to 100. A browser that refuses audio plays nothing, silently.
export function playSound(id: SoundId, volume: number) {
  try {
    const ctx = contextOf();
    // A suspended context freezes its clock: notes scheduled now would all play at the first click. Without a gesture
    // in progress (« Tester » is one), a page never clicked plays nothing.
    if (ctx.state !== "running" && !navigator.userActivation.isActive) return;
    void ctx.resume().catch(() => undefined);
    const master = ctx.createGain();
    master.gain.value = (Math.max(0, Math.min(100, volume)) / 100) * 0.5;
    master.connect(ctx.destination);
    const start = ctx.currentTime + 0.02;
    for (const [freq, at, length, wave, level = 1] of NOTES[id]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.linearRampToValueAtTime(level, start + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
      osc.connect(gain).connect(master);
      osc.start(start + at);
      osc.stop(start + at + length + 0.05);
    }
  } catch {
    // No audio on this device: nothing to play.
  }
}
