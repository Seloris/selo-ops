import { useId } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { sizeBadge, SIZES, type TodoItem, type TodoSize } from "./todoView.ts";
import { BackButton } from "./WorkbenchParts.tsx";
import styles from "./WorkbenchParts.module.css";

// `workbench` FR-22: « Lancer un dev », on a row and in the detail; blocked, it stays focusable (aria-disabled) so keyboard,
// touch and screen-reader users still reach its reason.
function LaunchButton({ item, block, isPending, isRow, onLaunch }: { item: TodoItem; block: string | null; isPending: boolean; isRow: boolean; onLaunch(): void }) {
  const reasonId = useId();
  const isBlocked = block !== null || isPending;
  return (
    <>
      <Button
        size="sm"
        variant={isRow ? "quiet" : "primary"}
        aria-disabled={isBlocked || undefined}
        title={block ?? undefined}
        aria-label={isRow ? t("workbench.todo.launchRow", { title: item.title }) : undefined}
        aria-describedby={block !== null ? reasonId : undefined}
        onClick={() => {
          if (!isBlocked) onLaunch();
        }}
      >
        {t("workbench.todo.launch")}
      </Button>
      {block !== null && (
        <span id={reasonId} className={styles.srOnly}>
          {block}
        </span>
      )}
    </>
  );
}

// `workbench` FR-19: the items in the file's order, each with its title, size badge, launch date and « Lancer un dev ».
export function TodoList({
  items,
  selected,
  isLaunchPending,
  blockOf,
  onSelect,
  onLaunch,
}: {
  items: TodoItem[];
  selected: string | null;
  isLaunchPending: boolean;
  blockOf(item: TodoItem): string | null;
  onSelect(id: string): void;
  onLaunch(item: TodoItem): void;
}) {
  return (
    <ul className={styles.list} aria-label={t("workbench.todos.label")}>
      {items.map((item) => (
        <li key={item.id} className={styles.item}>
          <button
            type="button"
            className={`${styles.row} ${styles.todo} ${styles.withAction} ${item.id === selected ? styles.selected : ""}`}
            aria-current={item.id === selected ? "true" : undefined}
            data-launched={item.launchedOn !== null ? "" : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{item.title}</span>
            <span className={styles.meta}>
              <Tag size="sm">{sizeBadge(item)}</Tag>
              {item.launchedOn !== null && <span className={styles.age}>{t("workbench.todo.launchedOn", { date: item.launchedOn })}</span>}
            </span>
          </button>
          {/* A sibling of the row's button, never inside it: its click never selects the row. */}
          <span className={styles.rowAction}>
            <LaunchButton item={item} block={blockOf(item)} isPending={isLaunchPending} isRow onLaunch={() => onLaunch(item)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// `workbench` FR-21, FR-22: one item, its size chosen by hand, « Modifier », « Supprimer » and « Lancer un dev ».
export function TodoDetail({
  item,
  launchBlock,
  isLaunchPending,
  isSizePending,
  onLaunch,
  onSize,
  onEdit,
  onRemove,
  onBack,
}: {
  item: TodoItem;
  launchBlock: string | null;
  isLaunchPending: boolean;
  isSizePending: boolean;
  onLaunch(): void;
  onSize(size: TodoSize): void;
  onEdit(): void;
  onRemove(): void;
  onBack(): void;
}) {
  return (
    <article className={styles.detail}>
      <BackButton label={t("workbench.todo.back")} onBack={onBack} />
      <h2 className={styles.detailTitle}>{item.title}</h2>
      <dl className={styles.facts}>
        <dt>{t("workbench.todo.size")}</dt>
        <dd>
          {sizeBadge(item)}
          {item.size !== null && ` (${t(item.isSizeChosen ? "workbench.todo.chosen" : "workbench.todo.estimated")})`}
        </dd>
        <dt>{t("workbench.todo.launchDate")}</dt>
        <dd>{item.launchedOn ?? t("workbench.todo.notLaunched")}</dd>
      </dl>
      <p className={styles.text}>{item.description ?? t("workbench.todo.noDescription")}</p>
      <div className={styles.actions}>
        <LaunchButton item={item} block={launchBlock} isPending={isLaunchPending} isRow={false} onLaunch={onLaunch} />
        <Button size="sm" onClick={onEdit}>
          {t("workbench.todo.edit")}
        </Button>
        <Button size="sm" variant="danger" onClick={onRemove}>
          {t("workbench.todo.remove")}
        </Button>
      </div>
      <section className={styles.section}>
        <h3 className={styles.heading}>{t("workbench.todo.size")}</h3>
        <Segmented<TodoSize | "">
          label={t("workbench.todo.size")}
          options={SIZES.map((size) => ({ value: size, label: size }))}
          value={item.size ?? ""}
          onChange={(size) => {
            if (size !== "" && !isSizePending) onSize(size);
          }}
        />
      </section>
    </article>
  );
}
