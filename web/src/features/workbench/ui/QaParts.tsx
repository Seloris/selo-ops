import type { CSSProperties } from "react";
import { Link } from "react-router";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import type { DevLaunch, DevLaunchDefaults } from "./devLaunch.ts";
import { DevLaunchButton } from "./DevLaunchButton.tsx";
import { BackButton, sessionLink } from "./WorkbenchParts.tsx";
import { countsText, qaHandOff, qaModeLabel, qaRunTitle, qaStateLabel, severityLabel, sortedChecks, verdictColor, verdictLabel, type QaCheck, type QaRun, type QaRunDetail } from "./qaView.ts";
import styles from "./WorkbenchParts.module.css";

const ageOf = (iso: string, now: number) => formatAge(now - Date.parse(iso), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });

// `workbench` FR-29: the recettes newest first, each with its mode, its request cut, its age, its state and its counts once reported.
export function QaList({ runs, selected, now, onSelect }: { runs: QaRun[]; selected: string | null; now: number; onSelect(runId: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.qa.label")}>
      {runs.map((run) => (
        <li key={run.id}>
          <button
            type="button"
            className={run.id === selected ? `${styles.row} ${styles.selected} ${styles.qa}` : `${styles.row} ${styles.qa}`}
            aria-current={run.id === selected ? "true" : undefined}
            onClick={() => onSelect(run.id)}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{qaRunTitle(run)}</span>
            <span className={styles.meta}>
              <Tag size="sm">{qaStateLabel(run.state)}</Tag>
              <span>{qaModeLabel(run.mode)}</span>
              {run.counts !== null && <span>{countsText(run.counts)}</span>}
              {run.isMalformed && <span>{t("workbench.qa.malformedShort")}</span>}
              <span className={styles.age}>{t("workbench.age", { age: ageOf(run.launchedAt, now) })}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const steps = (check: QaCheck) => check.steps.map((step, i) => `${String(i + 1)}. ${step}`).join("\n");

// `workbench` FR-31, FR-32: one recette's facts, its summary, then its checks « KO » first by severity, each « KO » with
// « Confier la correction », a dev launch button (FR-53).
export function QaDetail({
  run,
  devAgentId,
  project,
  launchDefaults,
  pendingIndex,
  onHandOff,
  onCreateBug,
  onGenerate,
  onBack,
}: {
  run: QaRunDetail;
  devAgentId: string | null | undefined;
  // The project's name: its dev agent is « {projet}/dev » (sessions-live FR-103).
  project: string;
  // The check whose hand-off is being sent, if any.
  pendingIndex: number | null;
  launchDefaults: DevLaunchDefaults | undefined;
  // `launch`: the person's choices, undefined for the defaults.
  onHandOff(index: number, launch: DevLaunch | undefined): void;
  // `workbench` FR-32: « Créer un bug », the check (its index in the report) as a Bug ticket.
  onCreateBug(check: QaCheck, index: number): void;
  // `workbench` FR-61: « Générer les tickets »; undefined while the tickets are not read.
  onGenerate: (() => void) | undefined;
  onBack(): void;
}) {
  return (
    <article className={styles.detail}>
      <BackButton label={t("workbench.qa.back")} onBack={onBack} />
      <h2 className={styles.detailTitle}>{qaRunTitle(run)}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.qa.modeLabel")}</dt>
        <dd>{qaModeLabel(run.mode)}</dd>
        <dt>{t("workbench.qa.stateLabel")}</dt>
        <dd>
          <Tag size="sm">{qaStateLabel(run.state)}</Tag>
        </dd>
        <dt>{t("workbench.qa.startLabel")}</dt>
        <dd>{new Date(run.launchedAt).toLocaleString("fr-FR")}</dd>
        {run.counts !== null && (
          <>
            <dt>{t("workbench.qa.countsLabel")}</dt>
            <dd>{countsText(run.counts)}</dd>
          </>
        )}
      </dl>
      {run.request !== null && <p className={styles.text}>{run.request}</p>}
      <div className={styles.actions}>
        <Link className={styles.link} to={sessionLink(run.sessionId)}>
          {t("workbench.detail.session")}
        </Link>
        {run.report !== null && (
          <Button size="sm" disabled={onGenerate === undefined} onClick={onGenerate}>
            {t("workbench.qa.gen.open")}
          </Button>
        )}
      </div>
      {run.report === null ? (
        <EmptyState>{t(run.isMalformed ? "workbench.qa.malformed" : run.state === "running" ? "workbench.qa.noReportYet" : "workbench.qa.noReport")}</EmptyState>
      ) : (
        <>
          <section className={styles.section}>
            <h3 className={styles.heading}>{t("workbench.qa.summary")}</h3>
            <MessageMarkdown text={run.report.summary} />
          </section>
          {sortedChecks(run.report.checks).map(({ check, index }) => (
            <QaCheckCard key={index} check={check} handOff={qaHandOff(check, devAgentId)} project={project} launchDefaults={launchDefaults} isPending={pendingIndex === index} onHandOff={(launch) => onHandOff(index, launch)} onCreateBug={() => onCreateBug(check, index)} />
          ))}
        </>
      )}
    </article>
  );
}

function QaCheckCard({
  check,
  handOff,
  project,
  launchDefaults,
  isPending,
  onHandOff,
  onCreateBug,
}: {
  check: QaCheck;
  handOff: ReturnType<typeof qaHandOff>;
  project: string;
  launchDefaults: DevLaunchDefaults | undefined;
  isPending: boolean;
  onHandOff(launch: DevLaunch | undefined): void;
  onCreateBug(): void;
}) {
  return (
    <section className={styles.check} style={{ "--entry-color": verdictColor(check.verdict) } as CSSProperties}>
      <h3 className={styles.checkTitle}>
        <Tag size="sm" color={verdictColor(check.verdict)}>
          {verdictLabel(check.verdict)}
        </Tag>
        {check.severity !== null && <Tag size="sm">{severityLabel(check.severity)}</Tag>}
        <span>{check.title}</span>
      </h3>
      {check.steps.length > 0 && <QaText label={t("workbench.qa.steps")} text={steps(check)} />}
      <QaText label={t("workbench.qa.expected")} text={check.expected} />
      <QaText label={t("workbench.qa.observed")} text={check.observed} />
      <QaText label={t("workbench.qa.evidence")} text={check.evidence} />
      {handOff.kind !== "hidden" && (
        <div className={styles.actions}>
          <DevLaunchButton
            label={handOff.kind === "handed" ? t("workbench.qa.handedOn", { date: handOff.date }) : t("workbench.qa.handOff")}
            align="start"
            disabled={handOff.kind !== "ready" || isPending}
            title={handOff.kind === "noAgent" ? t("workbench.qa.noDevAgent", { project }) : undefined}
            defaults={launchDefaults}
            summary={t("workbench.devLaunch.toAgent", { subject: check.title })}
            onLaunch={onHandOff}
          />
          <Button size="sm" variant="quiet" onClick={onCreateBug}>
            {t("workbench.qa.createBug")}
          </Button>
        </div>
      )}
    </section>
  );
}

function QaText({ label, text }: { label: string; text: string }) {
  if (text.trim() === "") return null;
  return (
    <div className={styles.section}>
      <h4 className={styles.heading}>{label}</h4>
      <MessageMarkdown text={text} />
    </div>
  );
}
