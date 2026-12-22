import { useState } from "react";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { SETUP_UPDATE, VERSION_COLORS, versionCompareOf, versionStateText } from "../../../shared/lib/versions.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChevronDownIcon, ChevronRightIcon, CopyIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { VersionCompare } from "../../../shared/ui/VersionCompare.tsx";
import { updatableOf, type SeloUpdateView } from "../../projects/ui/seloUpdate.ts";
import { SeloUpdateAction } from "../../projects/ui/SeloUpdateAction.tsx";
import type { PluginVersion, PluginVersions } from "../data/usePluginVersionsQuery.ts";
import styles from "./PluginVersionsSection.module.css";

type ListKind = "behind" | "unknown" | "projects";
type ProjectBehind = NonNullable<PluginVersion["projects"]>["behind"][number];

// app FR-45: the updates of the projects behind (`project` BR-44).
export interface ProjectUpdates {
  // The projects whose start is under way.
  starting: ReadonlySet<string>;
  // Why « Tout mettre à jour » left a project out, by project id.
  refusals: Record<string, string>;
  // Why « Tout mettre à jour » is disabled, null when it is not (sessions-live FR-60).
  off: string | null;
  isUpdatingAll: boolean;
  viewOf(project: ProjectBehind): SeloUpdateView;
  onStart(project: ProjectBehind): void;
  onStartAll(projects: ProjectBehind[]): void;
  // The window closes over the session opened.
  onOpenSession(): void;
}

// app FR-44, FR-45: « Plugins selo »: where the developed versions come from, then one row per plugin of the
// marketplace (one card below 640 px), each count opening its list, folded by default.
export function PluginVersionsSection({ data, error, updates, onCopy }: { data: PluginVersions | undefined; error: string | null; updates: ProjectUpdates; onCopy(text: string): Promise<boolean> }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // A failed read again keeps the last versions read.
  if (data === undefined) return error !== null ? <ErrorMessage>{t("settings.plugins.readError", { message: error })}</ErrorMessage> : <LoadingState>{t("settings.plugins.loading")}</LoadingState>;
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const { reference } = data;
  const lists = data.plugins.flatMap((p) => (["projects", "behind", "unknown"] as const).filter((kind) => open.has(`${p.name}:${kind}`)).map((kind) => ({ plugin: p, kind })));
  return (
    <div className={styles.section}>
      <p className={styles.where}>
        {reference === null ? (
          <b className={styles.unknown}>{t("settings.plugins.noReference")}</b>
        ) : (
          <>
            {t("settings.plugins.whereFrom")} <code className={styles.code}>{reference.root}</code>
            {reference.branch !== null && ` ${t("settings.plugins.branch", { branch: reference.branch })}`}
            {t("settings.plugins.whereInstalled")}
          </>
        )}{" "}
        {t("settings.plugins.kept")}
      </p>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("settings.plugins.plugin")}</th>
            <th scope="col">{t("settings.plugins.developed")}</th>
            <th scope="col">{t("settings.plugins.installed")}</th>
            <th scope="col">{t("settings.plugins.sessions")}</th>
            <th scope="col">{t("settings.plugins.projects")}</th>
          </tr>
        </thead>
        <tbody>
          {data.plugins.map((p) => (
            <tr key={p.name}>
              <th scope="row" className={styles.name}>
                {p.name}
              </th>
              <td data-label={t("settings.plugins.developed")}>{p.developed !== null ? <span className={styles.version}>{p.developed}</span> : t("settings.plugins.none")}</td>
              <td data-label={t("settings.plugins.installed")}>
                {p.installed.length === 0 ? (
                  t("settings.plugins.none")
                ) : (
                  <span className={styles.cell}>
                    {p.installed.map((i) => (
                      <VersionCompare key={i.version} version={i.version} developed={null} label={versionStateText(i.state)} color={VERSION_COLORS[i.state]} />
                    ))}
                  </span>
                )}
              </td>
              <td data-label={t("settings.plugins.sessions")}>
                <SessionCounts plugin={p} open={open} onToggle={toggle} />
              </td>
              <td data-label={t("settings.plugins.projects")}>
                <ProjectCounts plugin={p} open={open} onToggle={toggle} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {lists.map(({ plugin, kind }) => (
        <FoldedList key={`${plugin.name}:${kind}`} plugin={plugin} kind={kind} updates={updates} onCopy={onCopy} />
      ))}
    </div>
  );
}

function CountButton({ id, open, onToggle, children }: { id: string; open: ReadonlySet<string>; onToggle(key: string): void; children: string }) {
  const isOpen = open.has(id);
  return (
    <button type="button" className={styles.count} aria-expanded={isOpen} onClick={() => onToggle(id)}>
      {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
      {children}
    </button>
  );
}

const upToDate = () => (
  <Tag size="sm" color={VERSION_COLORS.upToDate}>
    {versionStateText("upToDate")}
  </Tag>
);

// app FR-44: its open sessions « En retard », then those « Inconnue », « À jour » when neither; « — » with no developed version.
function SessionCounts({ plugin: p, open, onToggle }: { plugin: PluginVersion; open: ReadonlySet<string>; onToggle(key: string): void }) {
  if (p.developed === null) return <>{t("settings.plugins.none")}</>;
  const behind = p.sessions.filter((s) => s.state === "behind").length;
  const unknown = p.sessions.length - behind;
  if (behind === 0 && unknown === 0) return upToDate();
  return (
    <span className={styles.cell}>
      {behind > 0 && (
        <CountButton id={`${p.name}:behind`} open={open} onToggle={onToggle}>
          {tn("settings.plugins.sessionsBehind", behind)}
        </CountButton>
      )}
      {unknown > 0 && (
        <CountButton id={`${p.name}:unknown`} open={open} onToggle={onToggle}>
          {tn("settings.plugins.sessionsUnknown", unknown)}
        </CountButton>
      )}
    </span>
  );
}

// app FR-44: selo-flow's projects « En retard » out of all; « — » for the other plugins.
function ProjectCounts({ plugin: p, open, onToggle }: { plugin: PluginVersion; open: ReadonlySet<string>; onToggle(key: string): void }) {
  if (p.projects === null || p.developed === null) return <>{t("settings.plugins.none")}</>;
  return (
    <span className={styles.cell}>
      {p.projects.behind.length > 0 ? (
        <CountButton id={`${p.name}:projects`} open={open} onToggle={onToggle}>
          {tn("settings.plugins.projectsBehind", p.projects.behind.length)}
        </CountButton>
      ) : (
        upToDate()
      )}
      <span className={styles.muted}>{t("settings.plugins.outOf", { count: p.projects.count })}</span>
    </span>
  );
}

// app FR-45: a count's list, under the table.
function FoldedList({ plugin: p, kind, updates, onCopy }: { plugin: PluginVersion; kind: ListKind; updates: ProjectUpdates; onCopy(text: string): Promise<boolean> }) {
  const sessions = p.sessions.filter((s) => s.state === kind);
  const title =
    kind === "projects"
      ? tn("settings.plugins.projectsBehind", p.projects?.behind.length ?? 0)
      : tn(kind === "behind" ? "settings.plugins.sessionsBehindTitle" : "settings.plugins.sessionsUnknownTitle", sessions.length);
  return (
    <section className={styles.folded} aria-label={`${p.name} · ${title}`}>
      <p className={styles.foldedTitle}>
        <b>
          {p.name} · {title}
        </b>
      </p>
      {kind === "projects" && <UpdateAll behind={p.projects?.behind ?? []} updates={updates} />}
      <ul className={styles.list}>
        {kind === "projects"
          ? (p.projects?.behind ?? []).map((project) => {
              const view = updates.viewOf(project);
              const refusal = view.kind === "start" && !view.isStarting ? updates.refusals[project.id] : undefined;
              return (
                <li key={project.id}>
                  <b>{project.name}</b>
                  <VersionCompare {...versionCompareOf(project.version, p.developed)} />
                  <span className={styles.push} />
                  <code className={styles.code}>{SETUP_UPDATE}</code>
                  <CopyButton text={SETUP_UPDATE} onCopy={onCopy} />
                  <SeloUpdateAction view={view} projectName={project.name} onStart={() => updates.onStart(project)} onOpenSession={updates.onOpenSession} />
                  {refusal !== undefined && (
                    <span className={styles.refusal} role="status">
                      {refusal}
                    </span>
                  )}
                </li>
              );
            })
          : sessions.map((s) => (
              <li key={s.id}>
                <Tag size="sm">{t(`sessions.state.${s.sessionState}` as MessageKey)}</Tag>
                <b className={styles.title}>{s.title}</b>
                <span className={styles.muted}>{s.branch !== null ? `${s.projectName} · ${s.branch}` : s.projectName}</span>
                {s.version !== null && <span className={styles.version}>{s.version}</span>}
                <Tag size="sm" color={VERSION_COLORS[s.state]}>
                  {versionStateText(s.state)}
                </Tag>
              </li>
            ))}
      </ul>
    </section>
  );
}

// app FR-45: « Tout mettre à jour », asked once, then one session per project that has none open.
function UpdateAll({ behind, updates }: { behind: ProjectBehind[]; updates: ProjectUpdates }) {
  const [isAsking, setAsking] = useState(false);
  const projects = updatableOf(behind, updates.starting);
  return (
    <div>
      <Button size="sm" title={updates.off ?? undefined} disabled={updates.off !== null || updates.isUpdatingAll || projects.length === 0} onClick={() => setAsking(true)}>
        {t(updates.isUpdatingAll ? "settings.plugins.updatingAll" : "settings.plugins.updateAll")}
      </Button>
      <ConfirmDialog
        isOpen={isAsking}
        title={tn("settings.plugins.updateAllTitle", projects.length)}
        message={t("settings.plugins.updateAllMessage")}
        confirmLabel={t("settings.plugins.updateAllConfirm")}
        confirmVariant="primary"
        cancelLabel={t("settings.plugins.updateAllCancel")}
        isPending={false}
        error={null}
        onConfirm={() => {
          setAsking(false);
          updates.onStartAll(projects);
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

// « Copier », then « Copiée » or « Copie refusée » once tried: Réglages has no page toast to say it.
function CopyButton({ text, onCopy }: { text: string; onCopy(text: string): Promise<boolean> }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <Button size="sm" variant="quiet" onClick={() => void onCopy(text).then(setCopied)}>
      <CopyIcon />
      {t(copied === null ? "settings.plugins.copy" : copied ? "settings.plugins.copied" : "settings.plugins.copyBlocked")}
    </Button>
  );
}
