import { useEffect, useRef, type ReactNode } from "react";
import { t } from "../lib/i18n/index.ts";
import { useDictation } from "../lib/useDictation.ts";
import { useNow } from "../lib/useNow.ts";
import { micLevel } from "../lib/wav.ts";
import { ErrorMessage } from "./ErrorMessage.tsx";
import { MicIcon, StopIcon } from "./icons.tsx";
import styles from "./TextArea.module.css";

// app FR-19: « 0:12 ».
function Elapsed({ since }: { since: number }) {
  const seconds = Math.max(0, Math.floor((useNow(1000) - since) / 1000));
  return <span>{`${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`}</span>;
}

// app FR-19: the microphone's live level, as bars; set on a CSS variable each frame, never through React state.
function LevelMeter({ analyser }: { analyser: AnalyserNode }) {
  const meter = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const samples = new Float32Array(analyser.fftSize);
    let frame = 0;
    const draw = () => {
      analyser.getFloatTimeDomainData(samples);
      meter.current?.style.setProperty("--level", String(micLevel(samples)));
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return (
    <span ref={meter} className={styles.meter} aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

// A text field with its « Dicter » button inside the app shell (app FR-19, FR-20), alone outside it: `children` draws the
// field, leaving the button its room when it has one; `insert` puts the text heard at its cursor.
export function Dictated({ insert, disabled, children }: { insert: (heard: string) => void; disabled: boolean; children: (hasMic: boolean) => ReactNode }) {
  const dictation = useDictation(insert);
  if (dictation === null) return children(false);
  const { phase, startedAt, analyser, note, isBlocked, toggle } = dictation;
  const label = phase === "recording" ? t("app.dictation.stop") : phase === "transcribing" ? t("app.dictation.transcribing") : t("app.dictation.start");
  return (
    <div className={styles.dictated}>
      <div className={styles.wrap}>
        {children(true)}
        <button
          type="button"
          className={`${styles.mic} ${isBlocked ? styles.blocked : ""} ${phase === "recording" ? styles.recording : ""} ${phase === "transcribing" ? styles.transcribing : ""}`}
          aria-label={label}
          aria-pressed={phase === "recording"}
          title={label}
          // A field disabled while it records (a reply sent) still lets the recording stop.
          disabled={(disabled && phase !== "recording") || phase === "transcribing"}
          onClick={toggle}
        >
          {phase === "recording" ? <StopIcon /> : <MicIcon />}
          {phase === "recording" && (
            <>
              <span>{label}</span>
              {analyser !== null && <LevelMeter analyser={analyser} />}
              <Elapsed since={startedAt} />
            </>
          )}
          {phase === "transcribing" && <span>{t("app.dictation.transcribing")}</span>}
        </button>
      </div>
      {note !== null && <ErrorMessage>{t(`app.dictation.${note}`)}</ErrorMessage>}
    </div>
  );
}
