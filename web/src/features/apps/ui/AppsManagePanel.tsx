import { useState, type ChangeEvent } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CloseIcon } from "../../../shared/ui/icons.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { appKey, defaultName, projectsOf, type App } from "./apps.ts";
import styles from "./AppsManagePanel.module.css";

export type AppChange = { isShown?: boolean; name?: string; description?: string };

// Technical default: 60 and 140 characters at most, as the API caps them.
const NAME_MAX = 60;
const DESCRIPTION_MAX = 140;

// `apps` FR-05: every app of every project, grouped by project, each change kept at once.
export function AppsManagePanel({ apps, error, onChange, onClose }: { apps: App[]; error: string | null; onChange(app: App, change: AppChange): Promise<unknown>; onClose(): void }) {
  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <h3>{t("apps.manage.title")}</h3>
        <span className={styles.close}>
          <IconButton label={t("apps.manage.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </span>
      </div>
      <div className={styles.body}>
        {error !== null && <ErrorMessage>{t("apps.manage.saveError", { error })}</ErrorMessage>}
        {apps.length === 0 && <p className={styles.hint}>{t("apps.page.noAppTitle")}</p>}
        {projectsOf(apps).map((p) => (
          <section key={p.projectId} className={styles.section}>
            <h4>{p.projectName}</h4>
            {p.apps.map((a) => (
              <AppSettingsRow key={appKey(a)} app={a} onChange={(change) => onChange(a, change)} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

// A field shows the stored value, but while the person types in it and until its save ends: a refused save gives the stored value back,
// and a value changed elsewhere shows on the next read. Kept when the field is left, trimmed, only when it changed.
function useStoredField(stored: string, save: (value: string) => Promise<unknown>) {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    value: draft ?? stored,
    onFocus: () => setDraft((d) => d ?? stored),
    onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: () => {
      const value = (draft ?? stored).trim();
      if (value === stored) return setDraft(null);
      setDraft(value);
      void save(value)
        .catch(() => undefined)
        .finally(() => setDraft(null));
    },
  };
}

function AppSettingsRow({ app, onChange }: { app: App; onChange(change: AppChange): Promise<unknown> }) {
  const name = useStoredField(app.name ?? "", (value) => onChange({ name: value }));
  const description = useStoredField(app.description ?? "", (value) => onChange({ description: value }));
  return (
    <div className={styles.app}>
      <div className={styles.line}>
        <span className={styles.component}>{app.component}</span>
        <Switch size="sm" label={t("apps.manage.show")} checked={app.isShown} onChange={(isShown) => void onChange({ isShown }).catch(() => undefined)} />
      </div>
      <TextInput aria-label={t("apps.manage.name", { app: defaultName(app) })} placeholder={defaultName(app)} maxLength={NAME_MAX} {...name} />
      <TextInput aria-label={t("apps.manage.description", { app: defaultName(app) })} placeholder={t("apps.manage.descriptionPlaceholder")} maxLength={DESCRIPTION_MAX} {...description} />
    </div>
  );
}
