import { useId, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { ideaKey, ideaTitle, isAsked, statusColor, statusLabel, statusOf, type Idea, type LandAvailability, type LandingEntry, type LaunchAvailability, type RunningLanding } from "./workbenchView.ts";
import styles from "./WorkbenchParts.module.css";

const ageOf = (iso: string, now: number) => formatAge(now - Date.parse(iso), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;
const colorOf = (e: LandingEntry) => ({ "--entry-color": statusColor(statusOf(e)) }) as CSSProperties;

// `workbench` FR-02: the entries newest first, each with its status, subject, worktree and age.
export function EntryList({ entries, selected, now, onSelect }: { entries: LandingEntry[]; selected: string | null; now: number; onSelect(worktree: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.landings.label")}>
      {entries.map((e) => (
        <li key={e.worktree}>
          <button
            type="button"
            className={e.worktree === selected ? `${styles.row} ${styles.selected}` : styles.row}
            aria-current={e.worktree === selected ? "true" : undefined}
            style={colorOf(e)}
            onClick={() => onSelect(e.worktree)}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{e.subject}</span>
            <span className={styles.meta}>
              <Tag size="sm" color={statusColor(statusOf(e))}>
                {statusLabel(statusOf(e))}
              </Tag>
              {isAsked(e) && <Tag size="sm">{t("workbench.land.requested")}</Tag>}
              <span className={styles.project}>{e.worktree}</span>
              <span className={styles.age}>{t("workbench.age", { age: ageOf(e.readyAt, now) })}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-03 to FR-07: one entry's facts, its body as Claude's Markdown, and its actions.
export function EntryDetail({
  entry,
  land,
  isLandPending,
  onLand,
  launch,
  isLaunchPending,
  onLaunch,
  onOpenFolder,
  onRemove,
  onBack,
}: {
  entry: LandingEntry;
  land: LandAvailability;
  isLandPending: boolean;
  onLand(): void;
  launch: LaunchAvailability;
  isLaunchPending: boolean;
  onLaunch(): void;
  onOpenFolder(): void;
  onRemove(): void;
  onBack(): void;
}) {
  const reasonId = useId();
  const status = statusOf(entry);
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      <h2 className={styles.detailTitle}>{entry.subject}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.detail.status")}</dt>
        <dd>
          <Tag size="sm" color={statusColor(status)}>
            {statusLabel(status)}
          </Tag>{" "}
          {isAsked(entry) && <Tag size="sm">{t("workbench.land.requested")}</Tag>}
        </dd>
        <dt>{t("workbench.detail.branch")}</dt>
        <dd className={styles.detailMono}>{entry.branch}</dd>
        <dt>{t("workbench.detail.commit")}</dt>
        <dd className={styles.detailMono}>{entry.sha}</dd>
        <dt>{t("workbench.detail.worktree")}</dt>
        <dd className={styles.detailMono}>{entry.path}</dd>
      </dl>
      {entry.status === "failed" && entry.reason !== null && (
        <p className={styles.launched}>
          <span className={styles.launchedText}>{t("workbench.detail.reason", { reason: entry.reason })}</span>
        </p>
      )}
      <div className={styles.actions}>
        <LandButtons entry={entry} land={land} isLandPending={isLandPending} onLand={onLand} launch={launch} isLaunchPending={isLaunchPending} onLaunch={onLaunch} reasonId={reasonId} />
        {entry.sessionId !== null ? (
          <Link className={styles.link} to={sessionLink(entry.sessionId)}>
            {t("workbench.detail.session")}
          </Link>
        ) : (
          <Button size="sm" variant="quiet" disabled title={t("workbench.detail.noSession")}>
            {t("workbench.detail.session")}
          </Button>
        )}
        <Button size="sm" variant="quiet" onClick={onOpenFolder}>
          {t("workbench.detail.openFolder")}
        </Button>
        <Button size="sm" variant="danger" onClick={onRemove}>
          {t("workbench.remove.button")}
        </Button>
      </div>
      {(land === "noAgent" || land === "agentOff") && (
        <p id={reasonId} className={styles.reason}>
          {t(land === "noAgent" ? "workbench.land.noAgent" : "workbench.land.agentOff")}
        </p>
      )}
      <section className={styles.section}>
        <h3 className={styles.heading}>{tn("workbench.detail.files", entry.files.length)}</h3>
        <ul className={styles.files}>
          {entry.files.map((f) => (
            <li key={f} className={styles.detailMono}>
              {f}
            </li>
          ))}
        </ul>
      </section>
      {entry.changelog !== null && (
        <section className={styles.section}>
          <h3 className={styles.heading}>{t("workbench.detail.changelog")}</h3>
          <p className={styles.text}>{entry.changelog}</p>
        </section>
      )}
      {entry.body.trim() !== "" && (
        <section className={styles.section}>
          <h3 className={styles.heading}>{t("workbench.detail.body")}</h3>
          <MessageMarkdown text={entry.body} />
        </section>
      )}
    </article>
  );
}

// `workbench` FR-04, FR-11: « Merger » and « Lancer le merge », in an entry's detail and on its row of the landing queue (FR-25);
// `reasonId`: the detail's note of a missing or switched-off dev agent, said on hover where there is none.
export function LandButtons({
  entry,
  land,
  isLandPending,
  onLand,
  launch,
  isLaunchPending,
  onLaunch,
  reasonId,
}: {
  entry: LandingEntry;
  land: LandAvailability;
  isLandPending: boolean;
  onLand(): void;
  launch: LaunchAvailability;
  isLaunchPending: boolean;
  onLaunch(): void;
  reasonId?: string;
}) {
  const hasReason = land === "noAgent" || land === "agentOff";
  return (
    <>
      {land !== "hidden" && (
        <Button
          variant="primary"
          size="sm"
          disabled={land === "noAgent" || land === "requested" || isAsked(entry) || isLandPending}
          title={land === "noAgent" ? t("workbench.land.noAgent") : land === "agentOff" && reasonId === undefined ? t("workbench.land.agentOff") : undefined}
          aria-describedby={hasReason ? reasonId : undefined}
          onClick={onLand}
        >
          {t("workbench.land.button")}
        </Button>
      )}
      {launch !== "hidden" && (
        <Button
          variant={land === "hidden" || land === "noAgent" ? "primary" : "quiet"}
          size="sm"
          disabled={launch === "launched" || launch === "running" || isLaunchPending}
          title={launch === "launched" ? t("workbench.launch.launched") : launch === "running" ? t("workbench.launch.running") : undefined}
          onClick={onLaunch}
        >
          {t("workbench.launch.button")}
        </Button>
      )}
    </>
  );
}

// `workbench` FR-25: the landing running now, then the entries waiting, oldest first; « en attente » in mode « Auto », their
// land buttons otherwise; nothing when there is neither.
export function LandingQueue({
  running,
  waiting,
  isAuto,
  actionsOf,
}: {
  running: RunningLanding;
  waiting: LandingEntry[];
  isAuto: boolean;
  actionsOf(entry: LandingEntry): ReactNode;
}) {
  const titleId = useId();
  if (running === null && waiting.length === 0) return null;
  return (
    <section className={styles.queue} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.heading}>
        {t("workbench.queue.title")}
      </h3>
      <ol className={styles.queueList}>
        {running !== null && (
          <li className={styles.queueItem}>
            <Tag size="sm" color={statusColor("landing")}>
              {t("workbench.queue.running")}
            </Tag>
            <span className={styles.project}>{running.worktree}</span>
            <Link className={styles.link} to={sessionLink(running.sessionId)}>
              {t("workbench.detail.session")}
            </Link>
          </li>
        )}
        {waiting.map((e) => (
          <li key={e.worktree} className={styles.queueItem}>
            <span className={styles.project}>{e.worktree}</span>
            <span className={styles.queueSubject}>{e.subject}</span>
            {isAuto ? <Tag size="sm">{t("workbench.queue.waiting")}</Tag> : <span className={styles.actions}>{actionsOf(e)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// `workbench` FR-03, FR-21: below 1100 px the detail takes the list's place, « Tout le Dashboard Projet » (or `label`) going back to it.
export function BackButton({ label = t("workbench.detail.back"), onBack }: { label?: string; onBack(): void }) {
  return (
    <span className={styles.back}>
      <Button size="sm" variant="ghost" onClick={onBack}>
        ← {label}
      </Button>
    </span>
  );
}

// `workbench` FR-03, FR-21: an address naming an entry, an idea or a to-do item the list no longer holds.
export function Gone({ text, backLabel, onBack }: { text: string; backLabel?: string; onBack(): void }) {
  return (
    <article className={styles.detail}>
      <BackButton label={backLabel} onBack={onBack} />
      <EmptyState>{text}</EmptyState>
    </article>
  );
}

// `workbench` FR-08: the ideas in the file's order, each with its title, scope and date.
export function IdeaList({ ideas, selected, onSelect }: { ideas: Idea[]; selected: string | null; onSelect(key: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.ideas.label")}>
      {ideas.map((idea, i) => (
        <li key={`${String(i)}-${ideaKey(idea)}`}>
          <button type="button" className={ideaKey(idea) === selected ? `${styles.row} ${styles.selected} ${styles.idea}` : `${styles.row} ${styles.idea}`} aria-current={ideaKey(idea) === selected ? "true" : undefined} onClick={() => onSelect(ideaKey(idea))}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{ideaTitle(idea)}</span>
            <span className={styles.meta}>
              {idea.scope !== null && <span className={styles.project}>{idea.scope}</span>}
              <span className={styles.age}>{idea.date}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-09, FR-16, FR-23: one idea, « Lancer », « Confier au dev », which hands it to the project's dev agent, disabled
// with its reason while the project has none, and « Convertir en à-faire ».
export function IdeaDetail({
  idea,
  handOffBlock,
  isHandOffPending,
  isConvertPending,
  onLaunch,
  onHandOff,
  onConvert,
  onBack,
}: {
  idea: Idea;
  handOffBlock: string | null;
  isHandOffPending: boolean;
  isConvertPending: boolean;
  onLaunch(): void;
  onHandOff(): void;
  onConvert(): void;
  onBack(): void;
}) {
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      <h2 className={styles.detailTitle}>{ideaTitle(idea)}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.idea.scope")}</dt>
        <dd className={styles.detailMono}>{idea.scope ?? t("workbench.idea.noScope")}</dd>
        <dt>{t("workbench.idea.date")}</dt>
        <dd>{idea.date}</dd>
      </dl>
      <p className={styles.text}>{idea.text}</p>
      <div className={styles.actions}>
        <Button variant="primary" size="sm" onClick={onLaunch}>
          {t("workbench.idea.launch")}
        </Button>
        <Button variant="quiet" size="sm" disabled={handOffBlock !== null || isHandOffPending} title={handOffBlock ?? undefined} onClick={onHandOff}>
          {t("workbench.handOff.button")}
        </Button>
        <Button variant="quiet" size="sm" disabled={isConvertPending} onClick={onConvert}>
          {t("workbench.idea.convert")}
        </Button>
      </div>
    </article>
  );
}
