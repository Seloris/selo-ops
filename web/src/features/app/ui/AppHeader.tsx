import type { ComponentProps } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Theme } from "../../../shared/lib/theme.ts";
import { GearIcon, MoonIcon, QuestionIcon, SunIcon } from "../../../shared/ui/icons.tsx";
import { NavTabs } from "../../../shared/ui/NavTabs.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import styles from "./AppHeader.module.css";
import { NotifyMenu } from "./NotifyMenu.tsx";
import { PhoneIndicator } from "./PhoneIndicator.tsx";

// app FR-02, FR-03, FR-05, FR-08 and FR-17: the header every page shares.
export function AppHeader({
  theme,
  onTheme,
  notify,
  isPhoneOn,
  isHelpPage,
  onHelp,
  onSettings,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  notify: ComponentProps<typeof NotifyMenu>;
  // app FR-17: the phone mode as read; off, its indicator shows.
  isPhoneOn: boolean;
  // On the help page itself, « Aide » is its current link, not a popup.
  isHelpPage: boolean;
  onHelp(): void;
  onSettings(): void;
}) {
  return (
    <header className={styles.bar}>
      <span className={styles.brand}>
        {/* The mark of public/icon.svg: a ring around a dot on a night tile. */}
        <svg className={styles.mark} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
          <rect className={styles.tile} width="512" height="512" rx="112" />
          <circle className={styles.ring} cx="256" cy="256" r="150" />
          <circle className={styles.dot} cx="256" cy="256" r="58" />
        </svg>
        <span className={styles.wordmark}>
          {t("app.brand.name")} <span className={styles.suffix}>{t("app.brand.suffix")}</span>
        </span>
      </span>
      <NavTabs
        label={t("app.nav.label")}
        tabs={[
          { label: t("app.nav.live"), to: "/", end: true },
          { label: t("app.nav.projects"), to: "/projects" },
          { label: t("app.nav.stats"), to: "/stats" },
          { label: t("app.nav.debug"), note: t("app.nav.soon") },
        ]}
      />
      <span className={styles.grow} />
      <NavTabs
        label={t("app.nav.helpLabel")}
        tabs={[isHelpPage ? { label: t("app.nav.help"), to: "/help", icon: <QuestionIcon /> } : { label: t("app.nav.help"), onClick: onHelp, icon: <QuestionIcon /> }]}
      />
      {!isPhoneOn && <PhoneIndicator onClick={onSettings} />}
      <NotifyMenu {...notify} />
      <NavTabs label={t("settings.nav.open")} tabs={[{ label: t("settings.nav.open"), onClick: onSettings, icon: <GearIcon /> }]} />
      <Segmented
        label={t("app.theme.label")}
        value={theme}
        onChange={onTheme}
        options={[
          { value: "light", label: t("app.theme.light"), icon: <SunIcon /> },
          { value: "dark", label: t("app.theme.dark"), icon: <MoonIcon /> },
        ]}
      />
    </header>
  );
}
