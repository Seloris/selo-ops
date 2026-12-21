import type { ReactNode } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ArrowRightIcon, BranchIcon, PersonIcon, TeamIcon, UnversionedIcon } from "../../../shared/ui/icons.tsx";
import { inheritedLine, localSettingsLine, manifestStateText, remoteText, type PlaceLine, type SectionId } from "./projectSettings.ts";
import styles from "./ProjectSettingsDialog.module.css";

type Overview = components["schemas"]["SettingsOverview"];
type Settings = components["schemas"]["ProjectSeloSettings"];
export type PlaceId = "a" | "b" | "c" | "d" | "e";

// Text whose `code` parts are paths or commands, in the mono font.
export function Mono({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className={styles.mono}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

// projects FR-38: « Où c’est stocké », one card per place holding the window's settings, its state read at opening.
// `baseBranch`: the manifest's base branch and whether it differs from its last commit (null while unread).
export function SettingsPlaces({
  root,
  overview,
  baseBranch,
  settings,
  onJump,
}: {
  root: string;
  overview: Overview;
  baseBranch: { branch: string; isUncommitted: boolean | null } | null;
  // undefined while read, or when its read failed.
  settings: Settings | undefined;
  onJump: (target: SectionId | PlaceId) => void;
}) {
  const c = overview.companion;
  const isDetached = c !== null;
  const link = (target: SectionId, text: string) => (
    <button type="button" className={styles.secLink} onClick={() => onJump(target)}>
      {text}
    </button>
  );
  const manifestState = baseBranch === null ? null : manifestStateText(baseBranch.isUncommitted, isDetached);
  const local = overview.localSettings;
  // An absent file is neither ignored nor not: git's answer only once it exists.
  const bTag = !local.isPresent || local.isIgnored === null ? "projects.places.unversioned" : local.isIgnored ? "projects.places.b.unversionedIgnored" : "projects.places.b.unversionedNotIgnored";
  return (
    <div className={styles.map}>
      <div className={styles.col}>
        <p className={styles.colHead}>
          {t("projects.places.inProject")} <span className={styles.mono}>{root}</span>
        </p>
        <Place
          id="a"
          title={t("projects.places.a.title")}
          path={isDetached ? `${c.home}/selo.yaml` : "selo.yaml"}
          tags={
            isDetached
              ? [
                  [<PersonIcon key="i" />, t("projects.places.a.private")],
                  [<BranchIcon key="i" />, t("projects.places.a.versionedCompanion")],
                ]
              : [
                  [<TeamIcon key="i" />, t("projects.places.a.shared")],
                  [<BranchIcon key="i" />, t("projects.places.a.versioned")],
                ]
          }
          holds={
            <>
              {link("repo", t("projects.repo.baseBranch"))} <Mono text={t("projects.places.a.key")} /> · {link("config", t("projects.config.title"))}
            </>
          }
          writtenBy={<Mono text={t("projects.places.a.writtenBy")} />}
          line={
            baseBranch && {
              tone: baseBranch.isUncommitted ? "warn" : "ok",
              text: (
                <>
                  <span className={styles.mono}>{`base_branch: ${baseBranch.branch}`}</span>
                  {manifestState !== null && ` · ${manifestState}`}
                </>
              ),
            }
          }
        />
        <Place
          id="b"
          title={t("projects.places.b.title")}
          path=".claude/settings.local.json"
          tags={[
            [<PersonIcon key="i" />, t("projects.places.personal")],
            [<UnversionedIcon key="i" />, t(bTag)],
          ]}
          holds={
            <>
              {link("review", t("settings.choice.label"))} · {link("flow", t("projects.flow.title"))}
              <Mono text={t("projects.places.b.holds")} />
            </>
          }
          writtenBy={t("projects.places.b.writtenBy")}
          line={localSettingsLine(local, settings?.values ?? null, settings?.state === "unreadable")}
        />
        <Place
          id="d"
          isGhost={!isDetached}
          title={t("projects.places.d.title")}
          path={isDetached ? t("projects.places.d.path") : t("projects.places.d.none")}
          tags={isDetached ? [[<PersonIcon key="i" />, t("projects.places.d.private")], [<BranchIcon key="i" />, t("projects.places.d.pushed")]] : [[<TeamIcon key="i" />, t("projects.places.d.attached")]]}
          holds={
            isDetached ? (
              <>
                {t("projects.places.d.holds")} · {link("repo", t("projects.repo.mode"))} · {link("companion", t("projects.companion.title"))}
              </>
            ) : (
              <>
                {t("projects.places.d.holdsAttached")} ({link("repo", t("projects.repo.mode"))})
              </>
            )
          }
          writtenBy={<Mono text={t(isDetached ? "projects.places.d.writtenBy" : "projects.places.d.writtenByAttached")} />}
          line={
            isDetached
              ? {
                  tone: c.filesError ? "warn" : "ok",
                  text: (
                    <>
                      {t("projects.places.d.branch")} <span className={styles.mono}>{c.branch}</span>
                      {c.files && ` · ${tn("projects.companion.count", c.files.length)}`}
                      {` · ${c.remote === null ? t("projects.places.d.noRemote") : t("projects.places.d.remote", { remote: remoteText(c.remote) })}`}
                    </>
                  ),
                }
              : null
          }
        />
      </div>
      <div className={styles.col}>
        <p className={styles.colHead}>{t("projects.places.machine")}</p>
        <Place
          id="c"
          title={t("projects.places.c.title")}
          path="~/.claude/settings.json"
          tags={[
            [<PersonIcon key="i" />, t("projects.places.personal")],
            [<UnversionedIcon key="i" />, t("projects.places.unversioned")],
          ]}
          holds={
            <>
              {t("projects.places.c.holds")} {link("flow", t("projects.flow.title"))}
            </>
          }
          writtenBy={t("projects.places.c.writtenBy")}
          line={settings ? { tone: "ok", text: inheritedLine(settings.inherited) } : null}
        />
        <p className={styles.inheritArrow}>
          <ArrowRightIcon />
          <span>{t("projects.places.inherit")}</span>
        </p>
        <Place
          id="e"
          isGhost
          title={t("projects.places.e.title")}
          path={t("projects.places.e.path")}
          tags={[
            [<PersonIcon key="i" />, t("projects.places.e.machine")],
            [<UnversionedIcon key="i" />, t("projects.places.unversioned")],
          ]}
          holds={t("projects.places.e.holds")}
          writtenBy={t("projects.places.e.writtenBy")}
          // `server` BR-08: the project's « Ports fixes » forced by Selo Ops, said only while they are.
          line={overview.isFixedPortsForced ? { tone: "ok", text: t("projects.places.e.forced") } : null}
        />
      </div>
    </div>
  );
}

function Place({
  id,
  title,
  path,
  tags,
  holds,
  writtenBy,
  line,
  isGhost = false,
}: {
  id: PlaceId;
  title: string;
  path: string;
  tags: [ReactNode, string][];
  holds: ReactNode;
  writtenBy: ReactNode;
  line: { tone: PlaceLine["tone"]; text: ReactNode } | null;
  isGhost?: boolean;
}) {
  return (
    <article className={`${styles.node} ${isGhost ? styles.ghostNode : ""}`} data-jump={id}>
      <header className={styles.nodeHead}>
        <b className={styles.letter}>{id.toUpperCase()}</b>
        <div className={styles.nodeTitles}>
          <span className={styles.nodeTitle}>{title}</span>
          <span className={`${styles.mono} ${styles.path}`}>{path}</span>
        </div>
      </header>
      <div className={styles.ovTags}>
        {tags.map(([icon, text]) => (
          <span key={text} className={`${styles.tag} ${styles.ovTag}`}>
            {icon}
            {text}
          </span>
        ))}
      </div>
      <dl className={styles.nodeFacts}>
        <div>
          <dt>{t("projects.places.holdsLabel")}</dt>
          <dd>{holds}</dd>
        </div>
        <div>
          <dt>{t("projects.places.writtenByLabel")}</dt>
          <dd>{writtenBy}</dd>
        </div>
      </dl>
      {line && (
        <p className={styles.live}>
          <i className={`${styles.liveDot} ${styles[line.tone]}`} />
          {line.text}
        </p>
      )}
    </article>
  );
}
