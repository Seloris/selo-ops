import { Fragment, type CSSProperties, type MouseEvent } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { OpenIcon } from "../../../shared/ui/icons.tsx";
import type { Session } from "../data/sessionView.ts";
import { InlineReplyField, type InlineReply, type ReplyPlace } from "./InlineReply.tsx";
import { mergedCount, type LandingEvent, type LandingStep, type WorkView } from "./landingWorks.ts";
import { age } from "./sessionText.ts";
import styles from "./LandingWorks.module.css";

const STEP_CLASS: Record<LandingStep, string | undefined> = {
  waiting: styles.wait,
  merging: styles.merging,
  conflict: styles.conflict,
  merged: styles.merged,
  later: styles.later,
};

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const shortSha = (sha: string) => sha.slice(0, 7);

// sessions-live FR-156: one segment per worktree in its step's colour, then « n/N » merged.
export function LandingProgress({ works }: { works: readonly WorkView[] }) {
  const merged = mergedCount(works);
  return (
    <span className={styles.progress} title={tn("sessions.landingWork.progressTitle", works.length, { merged })}>
      {works.map((w) => (
        <i key={w.worktree} className={STEP_CLASS[w.step]} />
      ))}
      <b>{t("sessions.landingWork.progress", { merged, total: works.length })}</b>
    </span>
  );
}

// sessions-live FR-157: « merge n/N » on a work's row while its landing runs; a click opens the landing session.
export function MergeHint({ hint, onOpen }: { hint: { landing: Session; merged: number; total: number }; onOpen: (id: string) => void }) {
  const open = (e: MouseEvent) => {
    e.stopPropagation();
    onOpen(hint.landing.id);
  };
  return (
    <span role="link" className={styles.hint} title={t("sessions.landingWork.hintTitle")} onClick={open}>
      {t("sessions.landingWork.hint", { merged: hint.merged, total: hint.total })}
    </span>
  );
}

// sessions-live FR-156: a sub-row per worktree, under the landing session's row (`depth` its indent) or in its detail
// (`isClock`: the time of day in place of the age): its step's dot, its work's title and ticket, its step (with its commit
// or its reason), a click opening its work's session when it still exists. `reply`: « Répondre » of its context menu (FR-165), its field
// under it; absent in the detail.
export function WorkRows({
  works,
  now,
  onOpen,
  depth = 0,
  isClock = false,
  reply,
  landing,
}: {
  works: readonly WorkView[];
  now: number;
  onOpen: (id: string) => void;
  depth?: number;
  isClock?: boolean;
  reply?: { landingId: string; inline: InlineReply };
  // `session` BR-90: the landing session, whose checkout's branch is the one its works merge into.
  landing: Pick<Session, "branches">;
}) {
  const place: ReplyPlace = `work-${reply?.landingId ?? ""}`;
  // « Mergé dans {branche} », as a work's own row says it (sessions-live FR-209).
  const mergedBranch = (w: WorkView): string | null => w.session?.track?.merged?.branch ?? landing.branches?.target ?? null;
  return (
    <div className={`${styles.works} ${isClock ? styles.inDetail : ""}`} style={{ "--depth": Math.min(depth, 3) } as CSSProperties}>
      {works.map((w) => {
        const at = w.step === "merged" ? (w.commit?.at ?? null) : w.step === "waiting" || w.step === "later" ? null : w.startedAt;
        const time = at === null ? t("sessions.landingWork.noTime") : isClock ? clockOf(at) : age(Math.max(0, now - Date.parse(at)));
        const session = w.session;
        const body = (
          <>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>
              <span className={styles.text}>{w.title}</span>
              {w.ticket !== null && <span className={styles.ticket}>{t("sessions.landingWork.ticket", { id: w.ticket })}</span>}
            </span>
            <span className={styles.step}>
              {w.step === "merged" && mergedBranch(w) !== null ? t("sessions.track.mergedInto", { branch: mergedBranch(w) ?? "" }) : t(`sessions.landingWork.step.${w.step}`)}
              {w.commit !== null && <span className={styles.sha}>{shortSha(w.commit.sha)}</span>}
              {w.step === "later" && w.reason !== null && <span className={styles.sub}>{w.reason}</span>}
            </span>
            <span className={styles.time}>
              {time}
              {session !== null && (
                <span className={styles.openMark} aria-hidden="true">
                  <OpenIcon />
                </span>
              )}
            </span>
          </>
        );
        return session === null ? (
          <div key={w.worktree} className={`${styles.work} ${STEP_CLASS[w.step]} ${styles.gone}`} data-menu="" title={t("sessions.landingWork.gone")}>
            {body}
          </div>
        ) : (
          <Fragment key={w.worktree}>
            <button type="button" className={`${styles.work} ${STEP_CLASS[w.step]} ${w.isSelected ? styles.selected : ""}`} aria-current={w.isSelected || undefined} title={t("sessions.landingWork.open")} data-menu={session.id} data-menu-place={place} onClick={() => onOpen(session.id)}>
              {body}
            </button>
            {reply && <InlineReplyField session={session} place={place} reply={reply.inline} />}
          </Fragment>
        );
      })}
    </div>
  );
}

// sessions-live FR-158: the detail's big progress, « n/N worktrees mergés », the train's version once released.
export function LandingProgressBody({ landing, works, now, onOpen }: { landing: Session; works: readonly WorkView[]; now: number; onOpen: (id: string) => void }) {
  const merged = mergedCount(works);
  return (
    <div className={styles.big}>
      <div className={styles.bigTop}>
        <span className={styles.bigCount}>{t("sessions.landingWork.progress", { merged, total: works.length })}</span>
        <span className={styles.bigOf}>{tn("sessions.detail.landingProgressOf", merged)}</span>
        {landing.landingRelease !== null && <span className={styles.version}>{t("sessions.landingEvent.version", { version: landing.landingRelease.version })}</span>}
      </div>
      <div className={styles.bars}>
        {works.map((w) => (
          <i key={w.worktree} className={STEP_CLASS[w.step]} />
        ))}
      </div>
      <WorkRows works={works} now={now} onOpen={onOpen} isClock landing={landing} />
    </div>
  );
}

const EVENT_CLASS = (e: LandingEvent): string | undefined => {
  switch (e.kind) {
    case "start":
    case "release":
      return styles.landing;
    case "begin":
      return `${styles.merging} ${e.work.step === "merged" ? styles.folded : ""}`;
    case "conflict":
      return styles.conflict;
    case "merged":
      return styles.merged;
    case "later":
      return styles.later;
    case "upcoming":
    case "upcomingRelease":
      return styles.wait;
    case "end":
      return e.outcome === "failed" ? styles.failed : e.outcome === "stopped" ? styles.later : styles.merged;
  }
};

function EventBody({ event: e, isTrain }: { event: LandingEvent; isTrain: boolean }) {
  const worktree = (w: WorkView) => (
    <>
      <span className={styles.worktree}>{w.worktree}</span>
      {w.ticket !== null && <span className={styles.ticket}>{t("sessions.landingWork.ticket", { id: w.ticket })}</span>}
    </>
  );
  switch (e.kind) {
    case "start":
      return (
        <>
          <span className={styles.l1}>
            <b>{t(e.isTrain ? "sessions.landingEvent.startTrain" : "sessions.landingEvent.start")}</b>
            {t(e.isTrain ? "sessions.landingEvent.startTrainFrom" : "sessions.landingEvent.startFrom")}
          </span>
          {e.isTrain && <span className={`${styles.l2} ${styles.sans}`}>{t("sessions.landingEvent.startTrainCount", { count: e.count })}</span>}
        </>
      );
    case "begin":
      return (
        <span className={styles.l1}>
          <b>{t("sessions.landingEvent.begin")}</b>
          {worktree(e.work)}
        </span>
      );
    case "conflict":
      return (
        <>
          <span className={styles.l1}>
            <b>{t("sessions.landingEvent.conflict")}</b>
            {worktree(e.work)}
          </span>
          {e.isNow && <span className={`${styles.l2} ${styles.sans}`}>{t("sessions.landingEvent.conflictNow")}</span>}
        </>
      );
    case "merged":
      return (
        <>
          <span className={styles.l1}>
            <b>{t("sessions.landingEvent.merged")}</b>
            {worktree(e.work)}
          </span>
          {e.work.commit !== null && (
            <span className={styles.l2}>
              <span className={styles.sha}>{shortSha(e.work.commit.sha)}</span> {e.work.commit.subject}
            </span>
          )}
        </>
      );
    case "later":
      return (
        <>
          <span className={styles.l1}>
            <b>{t("sessions.landingEvent.later")}</b>
            {worktree(e.work)}
          </span>
          {e.work.reason !== null && <span className={`${styles.l2} ${styles.sans}`}>{e.work.reason}</span>}
        </>
      );
    case "upcoming":
      return (
        <span className={`${styles.l1} ${styles.muted}`}>
          {t("sessions.landingEvent.upcoming")}
          <span className={styles.worktree}>{e.work.worktree}</span>
        </span>
      );
    case "upcomingRelease":
      return (
        <span className={`${styles.l1} ${styles.muted}`}>
          {t("sessions.landingEvent.upcomingRelease")}
          {e.version !== null && <span className={styles.worktree}>{t("sessions.landingEvent.version", { version: e.version })}</span>}
        </span>
      );
    case "release":
      return (
        <>
          <span className={styles.l1}>
            <b>{t("sessions.landingEvent.release")}</b>
            <span className={styles.version}>{t("sessions.landingEvent.version", { version: e.version })}</span>
          </span>
          <span className={styles.l2}>
            <span className={styles.sha}>{shortSha(e.sha)}</span>
          </span>
        </>
      );
    case "end": {
      const duration = age(e.durationMs);
      const text =
        e.outcome === "failed"
          ? t(isTrain ? "sessions.landingEvent.failedTrain" : "sessions.landingEvent.failed")
          : e.outcome === "stopped"
            ? t("sessions.landingEvent.stopped", { merged: e.merged, later: e.later })
            : isTrain
              ? tn("sessions.landingEvent.endTrain", e.merged, { duration })
              : t("sessions.landingEvent.end", { duration });
      return (
        <>
          <span className={styles.l1}>
            <b>{text}</b>
          </span>
          {e.outcome === "failed" && e.error !== null && <span className={`${styles.l2} ${styles.sans}`}>{e.error}</span>}
        </>
      );
    }
  }
}

// sessions-live FR-158: the landing's timeline, oldest first; on a phone, a merged worktree's start folds into its line.
export function LandingTimeline({ events, isTrain }: { events: readonly LandingEvent[]; isTrain: boolean }) {
  return (
    <ol className={styles.timeline}>
      {events.map((e, i) => {
        const at = "at" in e ? e.at : null;
        const isNow = "isNow" in e && e.isNow;
        return (
          <li key={i} className={`${styles.event} ${EVENT_CLASS(e) ?? ""} ${isNow ? styles.now : ""}`}>
            <span className={styles.clock}>{at === null ? "" : clockOf(at)}</span>
            <span className={styles.node} aria-hidden="true" />
            <span className={styles.body}>
              <EventBody event={e} isTrain={isTrain} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
