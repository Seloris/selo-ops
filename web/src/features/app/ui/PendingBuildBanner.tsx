import { useEffect, useRef, useState } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { ChevronDownIcon, ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import { sinceLabel, unblockCommand, type PendingBuild } from "../data/pendingBuild.ts";
import styles from "./PendingBuildBanner.module.css";

// `app` FR-22: one line per target left behind, in amber (skipped) or red (failed, its last failure unfolded on a click),
// with the command that unblocks it; no dismiss.
export function PendingBuildBanner({ builds }: { builds: PendingBuild[] }) {
  // « depuis » gains its day once midnight has passed.
  const now = useNow(60_000);
  return (
    <div role="status" className={styles.banner}>
      {builds.map((build) => (
        <Row key={build.target} build={build} now={now} />
      ))}
    </div>
  );
}

function Row({ build, now }: { build: PendingBuild; now: number }) {
  const command = unblockCommand(build);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "blocked">("idle");
  const [isOpen, setIsOpen] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () => {
    void copyText(command).then((isDone) => {
      setCopyState(isDone ? "copied" : "blocked");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopyState("idle"), 2000);
    });
  };
  const vars = { target: build.target, since: sinceLabel(build.since, now) };
  const title = t(build.reason === "install" ? "app.build.skipped" : "app.build.failed", vars);
  const { failure } = build;
  return (
    <div className={build.reason === "failed" ? `${styles.row} ${styles.failed}` : styles.row}>
      {failure === undefined ? (
        <p className={styles.title}>{title}</p>
      ) : (
        <button type="button" className={styles.toggle} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
          {title}
        </button>
      )}
      {failure !== undefined && isOpen && (
        <>
          <p className={styles.hint}>
            {t(failure.exitCode === null ? "app.build.lastFailure" : "app.build.lastFailureCode", { at: sinceLabel(failure.at, now), code: String(failure.exitCode) })}
          </p>
          <pre className={styles.lines}>{failure.lines.join("\n")}</pre>
        </>
      )}
      <CommandBox command={command} copyLabel={t(copyState === "copied" ? "app.build.copied" : copyState === "blocked" ? "app.build.copyBlocked" : "app.build.copy")} onCopy={copy} />
      {build.reason === "failed" && <p className={styles.hint}>{t("app.build.log")}</p>}
    </div>
  );
}
