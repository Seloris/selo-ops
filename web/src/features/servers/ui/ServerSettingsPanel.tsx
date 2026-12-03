import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CloseIcon, TrashIcon } from "../../../shared/ui/icons.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { ProjectServerSettings, SeenService } from "../data/useServers.ts";
import { SeenServiceForm } from "./SeenServiceForm.tsx";
import styles from "./ServerSettingsPanel.module.css";

export type SettingsChange = { isFixedPortsForced?: boolean; seenServices?: SeenService[]; reloads?: { name: string; value: boolean | null } };

const seenWhere = (s: SeenService) =>
  s.port !== undefined ? t("servers.settings.seenPort", { port: s.port }) : s.windowsService !== undefined ? t("servers.seen.windowsService", { name: s.windowsService }) : t("servers.seen.process", { name: s.processName ?? "" });

// `servers` FR-12: a project's server settings, each change kept at once.
export function ServerSettingsPanel({
  projectName,
  settings,
  isPending,
  error,
  saveError,
  isSaving,
  onChange,
  onClose,
}: {
  projectName: string;
  settings: ProjectServerSettings | undefined;
  isPending: boolean;
  error: string | null;
  saveError: string | null;
  isSaving: boolean;
  onChange(change: SettingsChange): void;
  onClose(): void;
}) {
  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <h3>{t("servers.settings.title", { project: projectName })}</h3>
        <span className={styles.close}>
          <IconButton label={t("servers.settings.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </span>
      </div>
      <div className={styles.body}>
        {isPending ? (
          <LoadingState>{t("servers.settings.loading")}</LoadingState>
        ) : settings === undefined ? (
          <ErrorMessage>{t("servers.settings.error", { error: error ?? "" })}</ErrorMessage>
        ) : (
          <>
            {saveError !== null && <ErrorMessage>{t("servers.settings.saveError", { error: saveError })}</ErrorMessage>}
            <section className={styles.section}>
              <h4>{t("servers.settings.fixedPortsTitle")}</h4>
              <Switch
                label={t("servers.settings.fixedPorts")}
                checked={settings.isFixedPortsForced || settings.isFixedPortsInManifest}
                disabled={settings.isFixedPortsInManifest || isSaving}
                onChange={(isFixedPortsForced) => onChange({ isFixedPortsForced })}
              />
              <p className={styles.hint}>{t(settings.isFixedPortsInManifest ? "servers.settings.fixedPortsManifest" : "servers.settings.fixedPortsHint")}</p>
            </section>
            {settings.components.length > 0 && (
              <section className={styles.section}>
                <h4>{t("servers.settings.reloadsTitle")}</h4>
                {settings.components.map((c) => (
                  <div key={c.name} className={styles.line}>
                    <Switch label={c.name} checked={c.reloads} disabled={isSaving} onChange={(value) => onChange({ reloads: { name: c.name, value } })} />
                    {c.isGuess ? (
                      <span className={styles.hint}>{t("servers.settings.guess")}</span>
                    ) : (
                      <Button size="sm" variant="ghost" disabled={isSaving} onClick={() => onChange({ reloads: { name: c.name, value: null } })}>
                        {t("servers.settings.backToGuess")}
                      </Button>
                    )}
                  </div>
                ))}
              </section>
            )}
            <section className={styles.section}>
              <h4>{t("servers.settings.seenTitle")}</h4>
              <p className={styles.hint}>{t("servers.settings.seenHint")}</p>
              {settings.seenServices.map((s, i) => (
                <div key={`${s.name}-${String(i)}`} className={styles.line}>
                  <span className={styles.seenName}>{s.name}</span>
                  <span className={styles.hint}>{seenWhere(s)}</span>
                  <IconButton label={t("servers.settings.remove", { name: s.name })} disabled={isSaving} onClick={() => onChange({ seenServices: settings.seenServices.filter((_, j) => j !== i) })}>
                    <TrashIcon />
                  </IconButton>
                </div>
              ))}
              <SeenServiceForm isPending={isSaving} onAdd={(s) => onChange({ seenServices: [...settings.seenServices, s] })} />
            </section>
            {settings.suggestedServices.length > 0 && (
              <section className={styles.section}>
                <h4>{t("servers.settings.suggestedTitle")}</h4>
                {settings.suggestedServices.map((s) => (
                  <div key={`${s.name}-${String(s.port)}`} className={styles.line}>
                    <span className={styles.seenName}>{s.name}</span>
                    <span className={styles.hint}>{t("servers.settings.seenPort", { port: s.port })}</span>
                    <Button size="sm" disabled={isSaving} onClick={() => onChange({ seenServices: [...settings.seenServices, { name: s.name, port: s.port }] })}>
                      {t("servers.settings.add")}
                    </Button>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
