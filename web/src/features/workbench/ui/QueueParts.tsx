import { useId, type CSSProperties } from "react";
import { Link } from "react-router";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { firstLineOf, handOffBlock, isStarted, launcherText, originLabel, PARALLELISM_CHOICES, parallelismLabel, reasonText, taskColor, taskStateLabel, type Queue, type QueueTask } from "./workbenchView.ts";
import styles from "./WorkbenchParts.module.css";
import queueStyles from "./QueueParts.module.css";

const ageOf = (iso: string, now: number) => formatAge(now - Date.parse(iso), { s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;
const colorOf = (task: QueueTask) => ({ "--entry-color": taskColor(task.state) }) as CSSProperties;
const sessionStateText = (task: QueueTask) => (task.sessionState === null ? null : t(`sessions.state.${task.sessionState}` as MessageKey));

// `workbench` FR-13: « {n} / {N} places », « Tâches en parallèle », « Ajouter une tâche », « Retirer les mergées », and the
// note while the CLI mode is off.
export function QueueHeader({ queue, isPending, onParallelism, onAdd, onClearLanded }: { queue: Queue; isPending: boolean; onParallelism(n: number): void; onAdd(): void; onClearLanded(): void }) {
  const selectId = useId();
  const hasLanded = queue.tasks.some((task) => task.state === "landed");
  const addBlock = handOffBlock(queue);
  return (
    <div className={queueStyles.header}>
      <div className={queueStyles.controls}>
        <span className={queueStyles.places}>{t("workbench.queue.places", { places: queue.places, parallelism: queue.parallelism })}</span>
        <label htmlFor={selectId} className={queueStyles.label}>
          {t("workbench.queue.parallelism")}
        </label>
        <span className={queueStyles.select}>
          <Select id={selectId} value={String(queue.parallelism)} disabled={isPending} onChange={(e) => onParallelism(Number(e.target.value))}>
            {PARALLELISM_CHOICES.map((n) => (
              <option key={n} value={n}>
                {parallelismLabel(n)}
              </option>
            ))}
          </Select>
        </span>
      </div>
      <div className={queueStyles.controls}>
        <Button variant="primary" size="sm" disabled={addBlock !== null} title={addBlock ?? undefined} onClick={onAdd}>
          {t("workbench.queue.add")}
        </Button>
        {hasLanded && (
          <Button variant="quiet" size="sm" disabled={isPending} onClick={onClearLanded}>
            {t("workbench.queue.clearLanded")}
          </Button>
        )}
      </div>
      {!queue.isCliLaunch && <p className={styles.reason}>{t("workbench.queue.cliOff")}</p>}
      {/* workbench FR-14: a typed task goes to the project's dev agent, which starts it through the queue. */}
      {addBlock !== null && <p className={styles.reason}>{addBlock}</p>}
    </div>
  );
}

// `workbench` FR-13: each task with its title, state, origin, age and, once started, its session's state.
export function TaskList({ tasks, selected, now, onSelect }: { tasks: QueueTask[]; selected: string | null; now: number; onSelect(id: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("workbench.queue.label")}>
      {tasks.map((task) => (
        <li key={task.id}>
          <button type="button" className={task.id === selected ? `${styles.row} ${styles.selected}` : styles.row} aria-current={task.id === selected ? "true" : undefined} style={colorOf(task)} onClick={() => onSelect(task.id)}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{task.title}</span>
            <span className={styles.request} title={task.request}>
              {firstLineOf(task.request)}
            </span>
            <span className={styles.meta}>
              <Tag size="sm" color={taskColor(task.state)}>
                {taskStateLabel(task.state)}
              </Tag>
              {task.position !== null && <span className={styles.age}>{t("workbench.task.position", { position: task.position })}</span>}
              <span>{launcherText(task)}</span>
              {originLabel(task.origin) !== null && <Tag size="sm">{originLabel(task.origin)}</Tag>}
              {sessionStateText(task) !== null && <span className={styles.project}>{sessionStateText(task)}</span>}
              <span className={styles.age}>{t("workbench.age", { age: ageOf(task.startedAt ?? task.createdAt, now) })}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-15: one task's facts and its actions.
export function TaskDetail({
  task,
  canMoveUp,
  canMoveDown,
  isPending,
  onMove,
  onRequeue,
  onRemove,
  onBack,
}: {
  task: QueueTask;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isPending: boolean;
  onMove(direction: "up" | "down"): void;
  onRequeue(): void;
  onRemove(): void;
  onBack(): void;
}) {
  const reason = reasonText(task);
  return (
    <article className={styles.detail}>
      <span className={styles.back}>
        <Button size="sm" variant="ghost" onClick={onBack}>
          ← {t("workbench.detail.back")}
        </Button>
      </span>
      <h2 className={styles.detailTitle}>{task.title}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.detail.status")}</dt>
        <dd>
          <Tag size="sm" color={taskColor(task.state)}>
            {taskStateLabel(task.state)}
          </Tag>
        </dd>
        <dt>{t("workbench.task.origin")}</dt>
        <dd>{originLabel(task.origin) ?? t(task.origin === "launch" ? "workbench.task.origin.launch" : "workbench.task.origin.typed")}</dd>
        <dt>{t("workbench.task.launcher")}</dt>
        <dd>{launcherText(task)}</dd>
        {sessionStateText(task) !== null && (
          <>
            <dt>{t("workbench.task.session")}</dt>
            <dd>{sessionStateText(task)}</dd>
          </>
        )}
      </dl>
      {reason !== null && (
        <p className={styles.launched}>
          <span className={styles.launchedText}>{reason}</span>
        </p>
      )}
      <div className={styles.actions}>
        {!isStarted(task) && (
          <>
            <Button size="sm" variant="quiet" disabled={!canMoveUp || isPending} onClick={() => onMove("up")}>
              {t("workbench.task.up")}
            </Button>
            <Button size="sm" variant="quiet" disabled={!canMoveDown || isPending} onClick={() => onMove("down")}>
              {t("workbench.task.down")}
            </Button>
          </>
        )}
        {task.sessionId !== null && (
          <Link className={styles.link} to={sessionLink(task.sessionId)}>
            {t("workbench.detail.session")}
          </Link>
        )}
        {task.state === "to-check" && (
          <Button size="sm" variant="primary" disabled={isPending} onClick={onRequeue}>
            {t("workbench.task.requeue")}
          </Button>
        )}
        <Button size="sm" variant="danger" disabled={isPending} onClick={onRemove}>
          {t("workbench.task.remove")}
        </Button>
      </div>
      <section className={styles.section}>
        <h3 className={styles.heading}>{t("workbench.task.request")}</h3>
        <p className={styles.text}>{task.request}</p>
      </section>
    </article>
  );
}
