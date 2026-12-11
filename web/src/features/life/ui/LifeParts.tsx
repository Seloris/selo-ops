import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { PenIcon, PlusIcon } from "../../../shared/ui/icons.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { colorVar, dueDayLabel, filingOf, type Favourite, type Filing, type Life, type LifeTodo } from "./lifeView.ts";
import styles from "./LifeParts.module.css";

type Places = Pick<Life, "areas" | "projects">;

// A block of a LifeOS page: its heading, what sits at its end, its content.
export function Section({ title, end, children }: { title: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionHead}>
        {title}
        {end !== undefined && <span className={styles.sectionEnd}>{end}</span>}
      </h2>
      {children}
    </section>
  );
}

export const Group = ({ children }: { children: ReactNode }) => <h3 className={styles.group}>{children}</h3>;
export const Muted = ({ children }: { children: ReactNode }) => <span className={styles.muted}>{children}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <p className={styles.empty}>{children}</p>;
export const Dot = ({ color, size = "sm" }: { color: string; size?: "sm" | "lg" }) => (
  <span className={size === "lg" ? `${styles.dot} ${styles.dotLarge}` : styles.dot} style={{ "--dot": color } as CSSProperties} aria-hidden="true" />
);

// A filing as a tag in its Area's colour, linking to its page.
export function FilingTag({ filing, places, isLink = true }: { filing: Filing; places: Places; isLink?: boolean }) {
  const shown = filingOf(filing, places);
  if (shown === null) return null;
  const style = { "--tag": colorVar(shown.color) } as CSSProperties;
  return isLink ? (
    <Link className={styles.filing} style={style} to={shown.to}>
      {shown.label}
    </Link>
  ) : (
    <span className={styles.filing} style={style}>
      {shown.label}
    </span>
  );
}

// `life` FR-01: a to-do's row.
export function TodoRow({
  todo,
  places,
  today,
  isFilingShown = true,
  isChecking,
  onCheck,
  onOpen,
}: {
  todo: LifeTodo;
  places: Places;
  today: string;
  isFilingShown?: boolean;
  // A check on its way: the box waits (a double click never skips two occurrences).
  isChecking: boolean;
  onCheck(isDone: boolean): void;
  onOpen(): void;
}) {
  const isDone = todo.doneOn !== null;
  const dueClass = todo.dueState === "late" ? styles.late : todo.dueState === "today" ? styles.soon : "";
  return (
    <div className={isDone ? `${styles.row} ${styles.done}` : styles.row}>
      <Checkbox checked={isDone} disabled={isChecking} aria-label={t(isDone ? "life.todo.uncheck" : "life.todo.check", { title: todo.title })} onChange={(e) => onCheck(e.target.checked)} />
      <button type="button" className={styles.title} onClick={onOpen}>
        {todo.title}
      </button>
      {todo.repeat !== "none" && <span className={styles.tag}>🔁 {t(`life.repeat.${todo.repeat}` as MessageKey)}</span>}
      {isFilingShown && <FilingTag filing={todo.filing} places={places} />}
      {todo.reminderTime !== null && <span className={styles.tag}>🔔 {todo.reminderTime}</span>}
      {todo.dueDate !== null && <span className={`${styles.tag} ${isDone ? "" : dueClass}`}>{dueDayLabel(todo.dueDate, today)}</span>}
    </div>
  );
}

// `life` FR-02: « + Ajouter une to-do, puis Entrée », and « Nouvelle to-do » opening the window.
export function QuickAdd({ isPending, onAdd, onNew }: { isPending: boolean; onAdd(title: string): void; onNew(): void }) {
  const [title, setTitle] = useState("");
  return (
    <div className={styles.quick}>
      <TextInput
        value={title}
        placeholder={t("life.todo.quick")}
        aria-label={t("life.todo.quickLabel")}
        maxLength={300}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          // Never disabled: a disabled field loses the focus, and the next to-do is typed at once.
          if (e.key !== "Enter" || title.trim() === "" || isPending) return;
          e.preventDefault();
          onAdd(title.trim());
          setTitle("");
        }}
      />
      <Button onClick={onNew}>
        <PlusIcon />
        {t("life.todoForm.new")}
      </Button>
    </div>
  );
}

// `life` FR-05: the favourites strip, each opening its address in a new tab, its pen opening its window, « × » removing it,
// « + Lien » adding one.
export function Favourites({ favourites, onAdd, onEdit, onRemove }: { favourites: Favourite[]; onAdd(): void; onEdit(favourite: Favourite): void; onRemove(favourite: Favourite): void }) {
  return (
    <div className={styles.favs}>
      {favourites.map((f) => (
        <span key={f.id} className={styles.fav}>
          <a href={f.url} target="_blank" rel="noopener noreferrer">
            {f.label}
          </a>
          <IconButton label={t("life.favourite.edit", { label: f.label })} onClick={() => onEdit(f)}>
            <PenIcon />
          </IconButton>
          <button type="button" className={styles.remove} aria-label={t("life.favourite.remove", { label: f.label })} title={t("life.favourite.remove", { label: f.label })} onClick={() => onRemove(f)}>
            ×
          </button>
        </span>
      ))}
      <button type="button" className={`${styles.fav} ${styles.add}`} onClick={onAdd}>
        <PlusIcon />
        {t("life.favourite.add")}
      </button>
    </div>
  );
}

// `life-notes` FR-01: a note's row, its title, its filing and its age.
export function NoteRow({ to, title, filing, age, places }: { to: string; title: string; filing?: Filing; age?: string; places: Places }) {
  return (
    <Link className={styles.row} to={to}>
      <span className={styles.title}>📝 {title}</span>
      {filing !== undefined && <FilingTag filing={filing} places={places} isLink={false} />}
      {age !== undefined && <span className={styles.muted}>{age}</span>}
    </Link>
  );
}
