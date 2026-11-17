import type { ComponentProps, Ref } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Theme } from "../../../shared/lib/theme.ts";
import { GearIcon, MoonIcon, QuestionIcon, SunIcon } from "../../../shared/ui/icons.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { NavTabs } from "../../../shared/ui/NavTabs.tsx";
import styles from "./AppHeader.module.css";
import { NotifyMenu } from "./NotifyMenu.tsx";
import { PhoneIndicator } from "./PhoneIndicator.tsx";

// app FR-02, FR-03, FR-05, FR-08 and FR-17: the header every page shares, one line; a page fills its two slots.
export function AppHeader({
  theme,
  onTheme,
  notify,
  isPhoneOn,
  isHelpPage,
  onHelp,
  onSettings,
  startSlotRef,
  endSlotRef,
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
  // Where a page puts its part of the line: after the tabs, and after the icons.
  startSlotRef: Ref<HTMLDivElement>;
  endSlotRef: Ref<HTMLDivElement>;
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
          { label: t("app.nav.bugs"), to: "/bugs" },
          { label: t("app.nav.debug"), note: t("app.nav.soon") },
        ]}
      />
      <div ref={startSlotRef} className={styles.slot} />
      <NavTabs
        label={t("app.nav.helpLabel")}
        tabs={[
          isHelpPage ? { label: t("app.nav.help"), to: "/help", icon: <QuestionIcon />, isIconOnly: true } : { label: t("app.nav.help"), onClick: onHelp, icon: <QuestionIcon />, isIconOnly: true },
        ]}
      />
      {!isPhoneOn && <PhoneIndicator onClick={onSettings} />}
      <NotifyMenu {...notify} />
      <NavTabs label={t("settings.nav.open")} tabs={[{ label: t("settings.nav.open"), onClick: onSettings, icon: <GearIcon />, isIconOnly: true }]} />
      {/* One icon that toggles Clair and Sombre, named after the theme it switches to. */}
      <IconButton label={theme === "dark" ? t("app.theme.toLight") : t("app.theme.toDark")} onClick={() => onTheme(theme === "dark" ? "light" : "dark")}>
        {theme === "dark" ? <SunIcon /> : <MoonIcon />}
      </IconButton>
      <div ref={endSlotRef} className={styles.endSlot} />
    </header>
  );
}
