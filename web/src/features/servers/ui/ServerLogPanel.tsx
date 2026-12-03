import { useEffect, useRef, useState } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CloseIcon, CopyIcon, PlayIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { ServerLog } from "../data/useServers.ts";
import { StatePill } from "./ServerRows.tsx";
import { isActive, logRows, stateText, toneOf, type ServerLike } from "./servers.ts";
import styles from "./ServerLogPanel.module.css";

// `servers` FR-11: a server's latest lines, read only, Selo Ops' own lines in green.
export function ServerLogPanel({
  server,
  context,
  log,
  isPending,
  error,
  isBusy,
  canStart,
  onAction,
  onClose,
}: {
  server: ServerLike;
  // « {projet} · {branche} · slot {n} ».
  context: string;
  log: ServerLog | undefined;
  isPending: boolean;
  error: string | null;
  isBusy: boolean;
  canStart: boolean;
  onAction(action: "start" | "restart"): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLPreElement>(null);
  const [isFollowing, setFollowing] = useState(true);
  const rows = log === undefined ? [] : logRows(log);
  const active = isActive(server);

  // « Suivre » keeps the bottom in view while it runs.
  useEffect(() => {
    const el = ref.current;
    if (el && isFollowing) el.scrollTop = el.scrollHeight;
  }, [log, isFollowing]);

  const toBottom = () => {
    setFollowing(true);
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <h3>{t("servers.log.title", { name: server.name })}</h3>
        <StatePill tone={toneOf(server)}>{stateText(server)}</StatePill>
        <span className={styles.kind}>{context}</span>
        <span className={styles.close}>
          <IconButton label={t("servers.log.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </span>
      </div>
      <div className={styles.bar}>
        {log?.command != null && (
          <span>
            <span className={styles.mono}>{log.command}</span> {t("servers.log.in")} <span className={styles.mono}>{log.folder}</span>
          </span>
        )}
        {log?.port != null && <span>{t("servers.log.port", { port: log.port })}</span>}
        <span className={styles.push}>
          <Switch size="sm" label={t("servers.log.follow")} checked={isFollowing} disabled={!active} onChange={(v) => (v ? toBottom() : setFollowing(false))} />
          {!isFollowing && (
            <Button size="sm" variant="ghost" onClick={toBottom}>
              {t("servers.log.toBottom")}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={log === undefined} onClick={() => void copyText(log?.lines.join("\n") ?? "")}>
            <CopyIcon />
            {t("servers.log.copy")}
          </Button>
          {active ? (
            <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => onAction("restart")}>
              <RefreshIcon />
              {t("servers.row.restart")}
            </Button>
          ) : (
            canStart && (
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => onAction("start")}>
                <PlayIcon />
                {t("servers.row.start")}
              </Button>
            )
          )}
        </span>
      </div>
      {error !== null && log === undefined ? (
        <div className={styles.status}>
          <ErrorMessage>{t("servers.log.error", { error })}</ErrorMessage>
        </div>
      ) : isPending ? (
        <div className={styles.status}>
          <LoadingState>{t("servers.log.loading")}</LoadingState>
        </div>
      ) : (
        <pre
          ref={ref}
          className={styles.log}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            // Scrolling up leaves « Suivre ».
            if (isFollowing && el.scrollHeight - el.scrollTop - el.clientHeight > 24) setFollowing(false);
          }}
        >
          {rows.map((row, i) =>
            row.kind === "line" ? (
              <span key={i}>{row.text}{"\n"}</span>
            ) : (
              <span key={i} className={styles.sys}>
                {row.text}
                {"\n"}
              </span>
            ),
          )}
        </pre>
      )}
      <div className={styles.foot}>{t("servers.log.kept")}</div>
    </div>
  );
}
