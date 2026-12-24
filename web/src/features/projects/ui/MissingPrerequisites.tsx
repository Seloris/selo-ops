import { useEffect, useRef, useState } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button, ButtonLink } from "../../../shared/ui/Button.tsx";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { gitCommandsOf, installBlockOf, missingText, type AddPrerequisites, type Missing, type SeloPluginName } from "./prerequisites.ts";
import styles from "./MissingPrerequisites.module.css";

const CLAUDE_INSTALL_URL = "https://code.claude.com/docs/fr/setup";

// projects FR-42: « Prérequis manquants », one line each with its action, above the form of « Ajouter un projet »;
// a failed read with none missing, its text alone.
export function MissingPrerequisites({ missing, prerequisites }: { missing: Missing[]; prerequisites: AddPrerequisites }) {
  const { hasFailed, isFetching, recheck } = prerequisites;
  return (
    <section className={styles.section} aria-labelledby={missing.length > 0 ? "missing-prerequisites-title" : undefined}>
      {missing.length > 0 && (
        <h3 id="missing-prerequisites-title" className={styles.title}>
          {t("projects.prerequisites.title")}
        </h3>
      )}
      {missing.length > 0 && (
        <ul className={styles.lines}>
          {missing.map((m) => (
            <li key={m.kind === "plugin" ? m.plugin.name : m.kind} className={styles.line}>
              <MissingLine missing={m} prerequisites={prerequisites} />
            </li>
          ))}
        </ul>
      )}
      {hasFailed && <ErrorMessage>{t("projects.prerequisites.unread")}</ErrorMessage>}
      <div>
        <Button size="sm" disabled={isFetching} onClick={recheck}>
          {t(isFetching ? "projects.prerequisites.reading" : "projects.prerequisites.recheck")}
        </Button>
      </div>
    </section>
  );
}

function MissingLine({ missing, prerequisites }: { missing: Missing; prerequisites: AddPrerequisites }) {
  const text = <span className={styles.text}>{missingText(missing)}</span>;
  if (missing.kind === "plugin") return <PluginLine plugin={missing.plugin} prerequisites={prerequisites} />;
  if (missing.kind === "cli") {
    const { isEnablingCli, enableCliError, enableCli } = prerequisites;
    return (
      <>
        <div className={styles.head}>
          {text}
          <Button size="sm" disabled={isEnablingCli} onClick={enableCli}>
            {t(isEnablingCli ? "projects.prerequisites.enabling" : "projects.prerequisites.enable")}
          </Button>
        </div>
        {enableCliError !== null && <ErrorMessage>{enableCliError}</ErrorMessage>}
      </>
    );
  }
  if (missing.kind === "claude")
    return (
      <>
        <div className={styles.head}>
          {text}
          <ButtonLink size="sm" href={CLAUDE_INSTALL_URL} target="_blank" rel="noopener noreferrer">
            {t("projects.prerequisites.claudeLink")}
          </ButtonLink>
        </div>
        <p className={styles.hint}>{t("projects.prerequisites.installThenRestart")}</p>
      </>
    );
  return (
    <>
      {text}
      {!missing.git.isFound && <p className={styles.hint}>{t("projects.prerequisites.installThenRestart")}</p>}
      {gitCommandsOf(missing.git).map((command) => (
        <GitCommand key={command} command={command} />
      ))}
    </>
  );
}

// projects FR-43: « Installer » shows the source and the commands; « Lancer l'installation » alone runs them, so
// « Réessayer » shows them again too.
function PluginLine({ plugin, prerequisites }: { plugin: Extract<Missing, { kind: "plugin" }>["plugin"]; prerequisites: AddPrerequisites }) {
  const { data, installing, installFailure, install } = prerequisites;
  const [isAsking, setAsking] = useState(false);
  const name: SeloPluginName = plugin.name;
  const isInstalling = installing === name;
  const block = installBlockOf(data?.isClaudeFound !== false, installing);
  const isOpen = isAsking && block === null;
  const failure = installFailure?.name === name && !isInstalling && !isOpen ? installFailure : null;
  return (
    <>
      <div className={styles.head}>
        <span className={styles.text}>{missingText({ kind: "plugin", plugin })}</span>
        {isInstalling ? (
          <span role="status" className={styles.hint}>
            {t("projects.prerequisites.installing")}
          </span>
        ) : (
          <Button size="sm" disabled={block !== null} title={block ?? undefined} aria-expanded={isOpen} aria-label={failure === null ? t("projects.prerequisites.installOf", { name }) : undefined} onClick={() => setAsking(!isOpen)}>
            {t(failure === null ? "projects.prerequisites.install" : "projects.prerequisites.retry")}
          </Button>
        )}
      </div>
      {failure !== null && (
        <>
          <ErrorMessage>{failure.text}</ErrorMessage>
          {failure.detail !== null && <pre className={styles.code}>{failure.detail}</pre>}
        </>
      )}
      {isOpen && (
        <div className={styles.confirm}>
          <p className={styles.hint}>{t("projects.prerequisites.source", { source: data?.marketplace.source ?? "" })}</p>
          <p className={styles.hint}>{t("projects.prerequisites.commands")}</p>
          <pre className={styles.code}>{plugin.commands.join("\n")}</pre>
          <div className={styles.actions}>
            <Button size="sm" onClick={() => setAsking(false)}>
              {t("projects.prerequisites.cancel")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setAsking(false);
                install(name);
              }}
            >
              {t("projects.prerequisites.confirm")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function GitCommand({ command }: { command: string }) {
  const [copyState, setCopyState] = useState<"copy" | "copied" | "copyBlocked">("copy");
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () =>
    void copyText(command).then((isCopied) => {
      setCopyState(isCopied ? "copied" : "copyBlocked");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopyState("copy"), 2000);
    });
  return <CommandBox command={command} copyLabel={t(`projects.prerequisites.${copyState}`)} onCopy={copy} />;
}
