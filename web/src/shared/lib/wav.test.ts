import { describe, expect, it } from "vitest";
import { encodeWav, micLevel } from "./wav.ts";

describe("encodeWav", () => {
  const ascii = (view: DataView, at: number, length: number) => String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(at + i)));

  it("writes a 16-bit mono PCM header for the sample rate and the sample count", () => {
    const view = new DataView(encodeWav(new Float32Array(3), 16000));
    expect(view.byteLength).toBe(44 + 3 * 2);
    expect(ascii(view, 0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 3 * 2);
    expect(ascii(view, 8, 8)).toBe("WAVEfmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(3 * 2);
  });

  it("turns each sample into a 16-bit integer, clipped beyond -1 and 1", () => {
    const view = new DataView(encodeWav(new Float32Array([0, 0.5, -1, 1, 2, -3]), 16000));
    const samples = Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 16383, -32768, 32767, 32767, -32768]);
  });
});

describe("micLevel", () => {
  it("reads silence as 0", () => {
    expect(micLevel(new Float32Array(128))).toBe(0);
  });

  it("grows with the loudness, capped at 1", () => {
    const quiet = micLevel(new Float32Array(128).fill(0.02));
    const loud = micLevel(new Float32Array(128).fill(0.1));
    expect(quiet).toBeGreaterThan(0);
    expect(loud).toBeGreaterThan(quiet);
    expect(micLevel(new Float32Array(128).fill(1))).toBe(1);
    expect(micLevel(new Float32Array(128).fill(-1))).toBe(1);
  });

  it("reads no samples as 0", () => {
    expect(micLevel(new Float32Array(0))).toBe(0);
  });
});
