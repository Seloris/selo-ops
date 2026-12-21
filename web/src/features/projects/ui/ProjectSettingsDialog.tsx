import type { ReactNode } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { changelogModeKey, filesByFolder } from "./projectSettings.ts";
import styles from "./ProjectSettingsDialog.module.css";

type Overview = components["schemas"]["SettingsOverview"];
type Manifest = NonNullable<Overview["manifest"]>;
type Companion = NonNullable<Overview["companion"]>;

export interface SettingsOverviewState {
  // undefined while read.
  overview: Overview | undefined;
  // The read's failure (an unknown project, the API down).
  error: string | null;
}

// projects FR-31: « Réglages du projet · {project} », over the page: « Configuration », « Mode », « Réglages selo » and, for a
// detached project, « Fichiers du compagnon »; only « Réglages selo » writes. `children` holds what shows over the window
// (its toast).
export function ProjectSettingsDialog({
  projectName,
  state,
  seloSettings,
  onClose,
  children,
}: {
  projectName: string;
  state: SettingsOverviewState;
  // projects FR-26: the same block as the project's view.
  seloSettings: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { overview, error } = state;
  return (
    <Modal title={t("projects.settings.dialogTitle", { project: projectName })} closeLabel={t("projects.settings.close")} onClose={onClose}>
      <div className={styles.sections}>
        {error !== null && <ErrorMessage>{t("projects.settings.readError", { message: error })}</ErrorMessage>}
        {overview === undefined && error === null && <LoadingState>{t("projects.settings.loading")}</LoadingState>}
        {overview && (
          <>
            <Section title={t("projects.config.title")}>
              {overview.manifest ? <Configuration manifest={overview.manifest} /> : <PartError error={overview.manifestError} missing={t("projects.config.seloFeedMissing")} unreadable={(message) => t("projects.config.unreadable", { message })} />}
            </Section>
            <Section title={t("projects.mode.title")}>
              <Mode companion={overview.companion} />
            </Section>
          </>
        )}
        {seloSettings}
        {overview?.companion && <CompanionFiles companion={overview.companion} />}
      </div>
      {children}
    </Modal>
  );
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h3 className={styles.heading}>
        {title}
        {aside && <span className={styles.muted}> · {aside}</span>}
      </h3>
      {children}
    </section>
  );
}

// A part's error by its code: selo-feed absent, else its own message.
function PartError({ error, missing, unreadable }: { error: Overview["manifestError"]; missing: string; unreadable: (message: string) => string }) {
  if (error === null) return null;
  return <ErrorMessage>{error.code === "selo_feed_missing" ? missing : unreadable(error.message)}</ErrorMessage>;
}

// projects FR-32: the manifest's facts, its components in stage order, its services, its warnings.
function Configuration({ manifest: m }: { manifest: Manifest }) {
  return (
    <>
      <dl className={styles.facts}>
        <Fact label={t("projects.config.baseBranch")} isMono>
          {m.baseBranch}
        </Fact>
        <Fact label={t("projects.config.selo")} isMono>
          {m.selo ?? t("projects.config.seloUnknown")}
        </Fact>
        <Fact label={t("projects.config.chat")}>{m.language.chat}</Fact>
        <Fact label={t("projects.config.repo")}>{m.language.repo}</Fact>
        <Fact label={t("projects.config.changelogLabel")}>{t(changelogModeKey(m.changelog))}</Fact>
      </dl>
      {m.fixedPorts && (
        <span>
          <Tag>{t("projects.config.fixedPorts")}</Tag>
        </span>
      )}
      {m.components.length > 0 && (
        <div className={styles.block}>
          <span className={styles.muted}>{t("projects.config.components")}</span>
          <ul className={styles.rows}>
            {m.components.map((c) => (
              <li key={c.name} className={styles.row}>
                <b>{c.name}</b>
                <span className={styles.mono}>{c.path}</span>
                {c.kind && <span>{`${t("projects.config.kind")} ${c.kind}`}</span>}
                {c.stack && <span>{`${t("projects.config.stack")} ${c.stack}`}</span>}
                {c.skin && <span>{`${t("projects.config.skin")} ${c.skin}`}</span>}
                {c.needs.length > 0 && <span>{`${t("projects.config.needs")} ${c.needs.join(", ")}`}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {m.services.length > 0 && (
        <div className={styles.block}>
          <span className={styles.muted}>{t("projects.config.services")}</span>
          <ul className={styles.rows}>
            {m.services.map((s) => (
              <li key={s.name} className={styles.row}>
                <b>{s.name}</b>
                <span className={styles.mono}>{t("projects.config.port", { port: s.port })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {m.warnings.length > 0 && (
        <div className={styles.block}>
          <span className={styles.muted}>{t("projects.config.warnings")}</span>
          <ul className={styles.warnings}>
            {m.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// projects FR-33: attached, or detached with its selo home, its kind of companion, its branch and its remote.
function Mode({ companion: c }: { companion: Overview["companion"] }) {
  if (c === null)
    return (
      <p className={styles.mode}>
        <b>{t("projects.add.attached")}</b> · {t("projects.add.attachedHint")}
      </p>
    );
  return (
    <>
      <p className={styles.mode}>
        <b>{t("projects.add.detached")}</b> · {t("projects.add.detachedHint")}
      </p>
      <span>
        <Tag>{t(c.isShared ? "projects.mode.shared" : "projects.mode.own")}</Tag>
      </span>
      <dl className={styles.facts}>
        <Fact label={t("projects.mode.home")} isMono>
          {c.home}
        </Fact>
        <Fact label={t("projects.mode.branch")} isMono>
          {c.branch}
        </Fact>
        {c.remote !== null && (
          <Fact label={t("projects.mode.remote")} isMono>
            {c.remote}
          </Fact>
        )}
      </dl>
    </>
  );
}

// projects FR-34: the files the companion commits for the project, by folder, read-only.
function CompanionFiles({ companion: c }: { companion: Companion }) {
  const files = c.files ?? [];
  return (
    <Section title={t("projects.companion.title")} aside={c.files ? tn("projects.companion.count", files.length) : undefined}>
      {c.filesError ? (
        <ErrorMessage>{c.filesError.code === "companion_branch_missing" ? t("projects.companion.branchMissing", { branch: c.branch }) : t("projects.companion.unreadable", { message: c.filesError.message })}</ErrorMessage>
      ) : files.length === 0 ? (
        <p className={styles.muted}>{t("projects.companion.none")}</p>
      ) : (
        <ul className={styles.groups}>
          {filesByFolder(files).map((g) => (
            <li key={g.folder}>
              <span className={`${styles.mono} ${styles.muted}`}>{g.folder === "" ? `${c.home}/` : `${g.folder}/`}</span>
              <ul className={styles.files}>
                {g.files.map((f) => (
                  <li key={f} className={styles.mono}>
                    {f}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Fact({ label, isMono = false, children }: { label: string; isMono?: boolean; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={isMono ? styles.mono : undefined}>{children}</dd>
    </div>
  );
}
