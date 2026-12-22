import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Button } from "../../../shared/ui/Button.tsx";
import { VersionCompare } from "../../../shared/ui/VersionCompare.tsx";
import { SETUP_UPDATE, versionCompareOf } from "../../../shared/lib/versions.ts";
import { BookIcon, BranchIcon, CopyIcon, EyeIcon, FileIcon, FolderIcon, LockIcon, MapIcon, SlidersIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { FlowSettings, ReviewChoices, type SeloSettingsState } from "./ProjectSeloSettings.tsx";
import { changelogModeKey, filesByFolder, sectionInView, sectionsOf, uncommittedText, type SectionId } from "./projectSettings.ts";
import type { SeloUpdateView } from "./seloUpdate.ts";
import { SeloUpdateAction } from "./SeloUpdateAction.tsx";
import { Mono, SettingsPlaces, type PlaceId } from "./SettingsPlaces.tsx";
import styles from "./ProjectSettingsDialog.module.css";

type Overview = components["schemas"]["SettingsOverview"];
type Manifest = NonNullable<Overview["manifest"]>;
type Companion = NonNullable<Overview["companion"]>;
type BaseBranch = components["schemas"]["BaseBranchResponse"];

export interface SettingsOverviewState {
  // undefined while read.
  overview: Overview | undefined;
  // The read's failure (an unknown project, the API down).
  error: string | null;
}

export interface BaseBranchState {
  // undefined while read.
  data: BaseBranch | undefined;
  // The read's failure, already worded.
  readError: string | null;
  // The branch being saved, shown at once.
  saving: string | undefined;
  saveError: string | null;
  onSave: (branch: string) => void;
}

const SECTIONS: Record<SectionId, { title: MessageKey; icon: ReactNode; hue: string; isReadOnly: boolean }> = {
  places: { title: "projects.places.title", icon: <MapIcon />, hue: "var(--hue-files)", isReadOnly: false },
  review: { title: "settings.choice.label", icon: <EyeIcon />, hue: "var(--hue-recap)", isReadOnly: false },
  flow: { title: "projects.flow.title", icon: <SlidersIcon />, hue: "var(--hue-trail)", isReadOnly: false },
  repo: { title: "projects.repo.title", icon: <BookIcon />, hue: "var(--hue-files)", isReadOnly: false },
  config: { title: "projects.config.title", icon: <FileIcon />, hue: "var(--text-muted)", isReadOnly: true },
  companion: { title: "projects.companion.title", icon: <FolderIcon />, hue: "var(--text-muted)", isReadOnly: true },
};

// projects FR-31: « Réglages du projet », over the page, 1000 px wide: its header names the project, its base branch and
// its mode; its sections listed on the left, the one in view marked, a click scrolling to it (below 640 px, a row of
// chips); each section's chip scrolls to its place in « Où c’est stocké » (FR-38). `children` holds what shows over the
// window (its toast).
export function ProjectSettingsDialog({
  projectName,
  root,
  logo,
  state,
  selo,
  baseBranch,
  developedFlow,
  update,
  onCopy,
  onClose,
  children,
}: {
  projectName: string;
  // The project's folder.
  root: string;
  logo: ReactNode;
  state: SettingsOverviewState;
  selo: SeloSettingsState;
  baseBranch: BaseBranchState;
  // projects FR-32: the developed selo-flow (`project` BR-38), null when unknown.
  developedFlow: string | null;
  // projects FR-41: its update, shown while it is behind.
  update: { view: SeloUpdateView; onStart: () => void };
  onCopy: (text: string) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { overview, error } = state;
  const isDetached = (overview?.companion ?? null) !== null;
  const sections = sectionsOf(isDetached);
  const contentRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<SectionId>("places");
  const radioName = useId();

  // A section clicked stays marked while its scroll runs, its end (no scroll for a moment) handing back to the scroll.
  const clicked = useRef<number | null>(null);

  // The section in view, read on each scroll of the content (`sectionInView`).
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const onScroll = () => {
      if (clicked.current !== null) return holdClick(clicked);
      const top = content.getBoundingClientRect().top;
      const tops = sectionsOf(isDetached).flatMap((id): [SectionId, number][] => {
        const el = content.querySelector(`[data-section="${id}"]`);
        return el ? [[id, el.getBoundingClientRect().top - top]] : [];
      });
      setCurrent(sectionInView(tops, content.clientHeight, content.scrollTop, content.scrollHeight - content.clientHeight - content.scrollTop));
    };
    content.addEventListener("scroll", onScroll, { passive: true });
    return () => content.removeEventListener("scroll", onScroll);
  }, [isDetached]);

  // Only the content scrolls: scrollIntoView would also scroll the window's own box, its header leaving the screen.
  const jump = (target: SectionId | PlaceId) => {
    const content = contentRef.current;
    const el = content?.querySelector(target.length === 1 ? `[data-jump="${target}"]` : `[data-section="${target}"]`);
    if (!content || !el) return;
    const top = el.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop - 12;
    if (target.length > 1) {
      holdClick(clicked);
      setCurrent(target as SectionId);
    }
    content.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  };
  const chip = (place: PlaceId, file: string, isReadOnly = false) => <Chip key={place} place={place} file={file} isReadOnly={isReadOnly} onJump={jump} />;
  const chipA = chip("a", "selo.yaml");
  const loading = overview === undefined && error === null && <LoadingState>{t("projects.settings.loading")}</LoadingState>;
  const branch = baseBranch.data?.branch ?? overview?.manifest?.baseBranch;

  return (
    <Modal
      title={t("projects.settings.open")}
      subtitle={
        <span className={styles.ident}>
          {logo}
          <b>{projectName}</b>
          {branch && (
            <span className={styles.branch} title={t("projects.repo.baseBranch")}>
              <BranchIcon />
              <span className={styles.mono}>{branch}</span>
              <span className={styles.branchWord}>{t("projects.settings.baseBranchWord")}</span>
            </span>
          )}
          {overview && <span className={styles.tag}>{t(isDetached ? "projects.add.detached" : "projects.add.attached")}</span>}
        </span>
      }
      size="wide"
      width={1000}
      isTitleWrapped
      closeLabel={t("projects.settings.close")}
      onClose={onClose}
    >
      <div className={styles.body}>
        <nav className={styles.nav} aria-label={t("projects.settings.nav")}>
          {sections.map((id) => (
            <button key={id} type="button" className={styles.navItem} aria-current={current === id ? "true" : undefined} onClick={() => jump(id)}>
              {SECTIONS[id].icon}
              <span>{t(SECTIONS[id].title)}</span>
              {SECTIONS[id].isReadOnly && (
                <i className={styles.navRo} title={t("projects.settings.readOnly")}>
                  <LockIcon />
                  <span className={styles.hidden}>{t("projects.settings.readOnly")}</span>
                </i>
              )}
            </button>
          ))}
        </nav>
        <div ref={contentRef} className={styles.content}>
          <Group id="places" desc={t("projects.places.desc")}>
            {error !== null && <ErrorMessage>{t("projects.settings.readError", { message: error })}</ErrorMessage>}
            {loading}
            {overview && (
              <SettingsPlaces
                root={root}
                overview={overview}
                baseBranch={branch ? { branch, isUncommitted: baseBranch.data?.isUncommitted ?? null } : null}
                settings={selo.settings}
                onJump={jump}
              />
            )}
          </Group>
          <Group id="review" desc={t("projects.review.desc")} chips={chip("b", "settings.local.json")}>
            <SeloRead state={selo} />
            <ReviewChoices state={selo} name={radioName} />
          </Group>
          <Group
            id="flow"
            desc={t("projects.flow.desc")}
            chips={
              <span className={styles.chips2}>
                {chip("b", "settings.local.json")}
                <span className={styles.sep}>{t("projects.settings.or")}</span>
                {chip("c", "~/.claude/settings.json", true)}
              </span>
            }
          >
            <FlowSettings state={selo} />
          </Group>
          <Group
            id="repo"
            desc={t("projects.repo.desc")}
            chips={
              <span className={styles.chips2}>
                {chipA}
                {isDetached && chip("d", ".selo/", true)}
              </span>
            }
          >
            <BaseBranchRow state={baseBranch} isDetached={isDetached} />
            {loading}
            {overview && <Mode companion={overview.companion} />}
          </Group>
          <Group id="config" desc={<Mono text={t("projects.config.desc")} />} chips={chip("a", "selo.yaml", true)}>
            {loading}
            {overview &&
              (overview.manifest ? (
                <Configuration manifest={overview.manifest} isForced={overview.isFixedPortsForced} developedFlow={developedFlow} onCopy={onCopy}>
                  <SeloUpdateAction view={update.view} projectName={projectName} onStart={update.onStart} onOpenSession={onClose} />
                </Configuration>
              ) : (
                <PartError error={overview.manifestError} missing={t("projects.config.seloFeedMissing")} unreadable={(message) => t("projects.config.unreadable", { message })} />
              ))}
          </Group>
          {overview?.companion && <CompanionFiles companion={overview.companion} chip={chip("d", ".selo/", true)} />}
        </div>
      </div>
      {children}
    </Modal>
  );
}

// A click's hold on the nav's mark, renewed by each scroll it causes, lifted once the scroll stops.
function holdClick(clicked: { current: number | null }) {
  if (clicked.current !== null) window.clearTimeout(clicked.current);
  clicked.current = window.setTimeout(() => (clicked.current = null), 150);
}

// A section of the window: its icon on its hue, its title and what it decides, the chips of the places holding it.
function Group({ id, desc, count, chips, children }: { id: SectionId; desc: ReactNode; count?: string; chips?: ReactNode; children: ReactNode }) {
  const s = SECTIONS[id];
  const title = t(s.title);
  return (
    <section className={`${styles.group} ${s.isReadOnly ? styles.groupRo : ""}`} data-section={id} aria-label={title}>
      <header className={styles.gHead}>
        <span className={styles.gIcon} style={{ "--hue": s.hue } as CSSProperties}>
          {s.icon}
        </span>
        <div className={styles.gTitles}>
          <h3 className={styles.gTitle}>
            {title}
            {count && <span className={styles.count}>{count}</span>}
          </h3>
          <p className={styles.gDesc}>{desc}</p>
        </div>
        {chips}
      </header>
      {children}
    </section>
  );
}

// projects FR-31: a section's chip, the letter and file of a place holding it, scrolling to that place (FR-38); a lock
// on a place this window only reads.
function Chip({ place, file, isReadOnly, onJump }: { place: PlaceId; file: string; isReadOnly: boolean; onJump: (place: PlaceId) => void }) {
  return (
    <button type="button" className={`${styles.scope} ${styles.store}`} title={t("projects.settings.chipTitle", { file })} onClick={() => onJump(place)}>
      <b className={styles.letter}>{place.toUpperCase()}</b>
      <span className={styles.mono}>{file}</span>
      {isReadOnly && (
        <>
          <LockIcon />
          <span className={styles.hidden}>{t("projects.settings.readOnly")}</span>
        </>
      )}
    </button>
  );
}

// The project's settings being read, or their read failed.
function SeloRead({ state }: { state: SeloSettingsState }) {
  if (state.error !== null) return <ErrorMessage>{state.error}</ErrorMessage>;
  if (state.settings === undefined) return <LoadingState>{t("projects.settings.loading")}</LoadingState>;
  return null;
}

// A part's error by its code: selo-feed absent, else its own message.
function PartError({ error, missing, unreadable }: { error: Overview["manifestError"]; missing: string; unreadable: (message: string) => string }) {
  if (error === null) return null;
  return <ErrorMessage>{error.code === "selo_feed_missing" ? missing : unreadable(error.message)}</ErrorMessage>;
}

// projects FR-39, `project` BR-15: « Branche de base », among the repository's local branches, saved at once; « modifié, à
// commiter » in the repository that holds the manifest while it differs from its last commit.
function BaseBranchRow({ state, isDetached }: { state: BaseBranchState; isDetached: boolean }) {
  const { data, readError, saving, saveError, onSave } = state;
  const label = t("projects.repo.baseBranch");
  return (
    <>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span className={styles.rowLabel}>{label}</span>
          <span className={styles.help}>{t("projects.repo.baseBranchHelp")}</span>
        </div>
        <div className={`${styles.control} ${styles.stack}`}>
          {data === undefined && readError === null && <LoadingState>{t("projects.repo.loading")}</LoadingState>}
          {data && (
            <span className={`${styles.select} ${styles.field}`}>
              <Select aria-label={label} value={saving ?? data.branch} disabled={saving !== undefined} onChange={(e) => e.target.value !== data.branch && onSave(e.target.value)}>
                {/* A manifest naming a branch the repository lacks still shows it, so that the field never lies. */}
                {[...new Set([data.branch, ...data.branches])].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            </span>
          )}
          {data?.isUncommitted && <span className={`${styles.tag} ${styles.tagWarn}`}>{uncommittedText(isDetached)}</span>}
        </div>
      </div>
      {readError !== null && <ErrorMessage>{t("projects.repo.readFailed", { message: readError })}</ErrorMessage>}
      {saveError !== null && <ErrorMessage>{t("projects.repo.saveFailed", { message: saveError })}</ErrorMessage>}
    </>
  );
}

// projects FR-33: attached, or detached with its selo home, its kind of companion, its branch and its remote.
function Mode({ companion: c }: { companion: Overview["companion"] }) {
  return (
    <>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <span className={styles.rowLabel}>{t("projects.repo.mode")}</span>
          <span className={styles.help}>
            <Mono text={t("projects.repo.modeHelp")} />
          </span>
        </div>
        <div className={`${styles.control} ${styles.stack} ${styles.modeBox}`}>
          <span className={styles.mode}>
            <b>{t(c === null ? "projects.add.attached" : "projects.add.detached")}</b>
            {c && <span className={styles.tag}>{t(c.isShared ? "projects.mode.shared" : "projects.mode.own")}</span>}
          </span>
          <span className={styles.modeText}>{t(c === null ? "projects.add.attachedHint" : "projects.add.detachedHint")}</span>
          {c && <span className={`${styles.help} ${styles.modeHelp}`}>{t("projects.mode.kindHelp")}</span>}
        </div>
      </div>
      {c && (
        <dl className={`${styles.facts} ${styles.factsInGroup}`}>
          <Fact label={t("projects.mode.home")} help={t("projects.mode.homeHelp")} isMono>
            {c.home}
          </Fact>
          <Fact label={t("projects.mode.branch")} help={t("projects.mode.branchHelp")} isMono>
            {c.branch}
          </Fact>
          <Fact label={t("projects.mode.remote")} help={t("projects.mode.remoteHelp")} isMono={c.remote !== null}>
            {c.remote ?? t("projects.mode.noRemote")}
          </Fact>
        </dl>
      )}
    </>
  );
}

// projects FR-32: the manifest's facts, its fixed ports (and Selo Ops' forced ones, `server` BR-08), its components in
// stage order, its services, its warnings, each with what it says; its selo version's state, and when « En retard » the
// command that brings it up to date (`project` BR-40) with « Copier » and `children`, its « Mettre à jour » (FR-41).
function Configuration({ manifest: m, isForced, developedFlow, onCopy, children }: { manifest: Manifest; isForced: boolean; developedFlow: string | null; onCopy: (text: string) => void; children: ReactNode }) {
  const none = <span className={styles.none}>—</span>;
  const selo = versionCompareOf(m.selo, developedFlow);
  return (
    <>
      <dl className={styles.facts}>
        <Fact label={t("projects.config.selo")} help={t("projects.config.seloHelp")}>
          <span className={styles.selo}>
            <VersionCompare
              {...selo}
              developed={null}
              note={m.selo === null ? t("projects.config.seloUnknown") : developedFlow !== null && selo.state !== "upToDate" ? t("projects.config.seloDeveloped", { version: developedFlow }) : undefined}
            />
            {selo.state === "behind" && (
              <span className={styles.command}>
                <code className={styles.mono}>{SETUP_UPDATE}</code>
                <Button size="sm" variant="quiet" onClick={() => onCopy(SETUP_UPDATE)}>
                  <CopyIcon />
                  {t("projects.config.copy")}
                </Button>
                {children}
              </span>
            )}
          </span>
        </Fact>
        <Fact label={t("projects.config.chat")} help={t("projects.config.chatHelp")}>
          {m.language.chat}
        </Fact>
        <Fact label={t("projects.config.repo")} help={t("projects.config.repoHelp")}>
          {m.language.repo}
        </Fact>
        <Fact label={t("projects.config.changelogLabel")} help={t("projects.config.changelogHelp")}>
          {t(changelogModeKey(m.changelog))}
        </Fact>
      </dl>
      {m.fixedPorts && (
        <p className={styles.inline}>
          <span className={styles.tag}>{t("projects.config.fixedPorts")}</span>
          {isForced && (
            <span className={styles.tag} title={t("projects.config.forcedHint")}>
              <LockIcon />
              {t("projects.config.forced")}
            </span>
          )}
          <span className={styles.help}>{t("projects.config.fixedPortsHelp")}</span>
        </p>
      )}
      {m.components.length > 0 && (
        <>
          <h4 className={styles.sub}>
            {t("projects.config.components")} <span className={styles.count}>{m.components.length}</span>
          </h4>
          <p className={`${styles.help} ${styles.subHelp}`}>{t("projects.config.componentsHelp")}</p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("projects.config.component")}</th>
                <th>{t("projects.config.folder")}</th>
                <th>{t("projects.config.kind")}</th>
                <th>{t("projects.config.stack")}</th>
                <th>{t("projects.config.skin")}</th>
                <th>{t("projects.config.needs")}</th>
              </tr>
            </thead>
            <tbody>
              {m.components.map((c) => (
                <tr key={c.name}>
                  <td>
                    <b>{c.name}</b>
                  </td>
                  <td className={styles.mono}>{c.path}</td>
                  <td>{c.kind ?? none}</td>
                  <td>{c.stack ?? none}</td>
                  <td>{c.skin ?? none}</td>
                  <td>{c.needs.length > 0 ? c.needs.join(", ") : none}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {m.services.length > 0 && (
        <>
          <h4 className={styles.sub}>
            {t("projects.config.services")} <span className={styles.count}>{m.services.length}</span>
          </h4>
          <p className={`${styles.help} ${styles.subHelp}`}>{t("projects.config.servicesHelp")}</p>
          <ul className={styles.chips}>
            {m.services.map((s) => (
              <li key={s.name}>
                <b>{s.name}</b>
                <span className={styles.mono}>{t("projects.config.port", { port: s.port })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {m.warnings.length > 0 && (
        <>
          <h4 className={styles.sub}>
            {t("projects.config.warnings")} <span className={styles.count}>{m.warnings.length}</span>
          </h4>
          <p className={`${styles.help} ${styles.subHelp}`}>{t("projects.config.warningsHelp")}</p>
          <ul className={styles.warnings}>
            {m.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

// projects FR-34: the files the companion commits for the project, by folder, read-only.
function CompanionFiles({ companion: c, chip }: { companion: Companion; chip: ReactNode }) {
  const files = c.files ?? [];
  return (
    <Group id="companion" desc={t("projects.companion.desc", { home: c.home })} count={c.files ? tn("projects.companion.count", files.length) : undefined} chips={chip}>
      {c.filesError ? (
        <ErrorMessage>{c.filesError.code === "companion_branch_missing" ? t("projects.companion.branchMissing", { branch: c.branch }) : t("projects.companion.unreadable", { message: c.filesError.message })}</ErrorMessage>
      ) : files.length === 0 ? (
        <p className={styles.help}>{t("projects.companion.none")}</p>
      ) : (
        <ul className={styles.tree}>
          {filesByFolder(files).map((g) => (
            <li key={g.folder}>
              <span className={styles.folder}>
                <FolderIcon />
                {g.folder === "" ? `${c.home}/` : `${g.folder}/`}
              </span>
              <ul>
                {g.files.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
}

function Fact({ label, help, isMono = false, children }: { label: string; help: string; isMono?: boolean; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={isMono ? styles.mono : undefined}>{children}</dd>
      <span className={`${styles.help} ${styles.factHelp}`}>{help}</span>
    </div>
  );
}
