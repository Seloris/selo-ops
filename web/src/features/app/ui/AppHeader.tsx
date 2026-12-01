import type { ComponentProps, Ref } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import type { Theme } from "../../../shared/lib/theme.ts";
import type { Look } from "../data/desktop.ts";
import { GearIcon, MoonIcon, QuestionIcon, SunIcon } from "../../../shared/ui/icons.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { NavTabs } from "../../../shared/ui/NavTabs.tsx";
import styles from "./AppHeader.module.css";
import { NotificationCenter } from "./NotificationCenter.tsx";
import { PhoneIndicator } from "./PhoneIndicator.tsx";
import { PhoneQrMenu } from "./PhoneQrMenu.tsx";
import { QuotaHoldIndicator } from "./QuotaHoldIndicator.tsx";
import { UpdateBadge } from "./UpdateBadge.tsx";

// app FR-02, FR-03, FR-05, FR-08, FR-17, FR-23, FR-27, FR-30 and FR-37: the header every page shares, one line; a page fills its two slots.
export function AppHeader({
  theme,
  onTheme,
  look,
  notify,
  isPhoneOn,
  quotaHold,
  phoneUrl,
  version,
  update,
  openBugs,
  isHelpPage,
  onHelp,
  onSettings,
  startSlotRef,
  endSlotRef,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  // app FR-03, FR-24: the sessions' look the header's icon shows, the browser tab's own.
  look: Look;
  notify: ComponentProps<typeof NotificationCenter>;
  // app FR-17: the phone mode as read; off, its indicator shows.
  isPhoneOn: boolean;
  // app FR-37: while the quota holds Selo Ops' own starts, its text and its window; null otherwise.
  quotaHold: { text: string; title: string } | null;
  // app FR-30: the address a phone opens, null when none is set.
  phoneUrl: string | null;
  // app FR-03: the version shown, and the interface's own when it differs (shownVersions).
  version: { version: string; built: string | null };
  // app FR-27: the update offered beside the version, null when none.
  update: ComponentProps<typeof UpdateBadge> | null;
  // app FR-23: the open bugs, in the « Bugs » tab's badge, none at 0.
  openBugs: number;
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
        {/* app FR-03: the app's icon in the sessions' look, its full drawing; « au repos » is the app's own icon.svg. */}
        <img className={styles.mark} src={look === "idle" ? "/icon.svg" : `/icon-${look}.svg`} alt={t(`app.brand.look.${look}`)} />
        <span className={styles.wordmark}>
          {t("app.brand.name")} <span className={styles.suffix}>{t("app.brand.suffix")}</span>
        </span>
        <span
          className={styles.version}
          title={t(version.built === null ? "app.brand.versionTitle" : "app.brand.versionStaleTitle", { version: version.version, built: version.built ?? "" })}
        >
          {t(version.built === null ? "app.brand.version" : "app.brand.versionStale", { version: version.version, built: version.built ?? "" })}
        </span>
        {update !== null && <UpdateBadge {...update} />}
      </span>
      <NavTabs
        label={t("app.nav.label")}
        tabs={[
          { label: t("app.nav.live"), to: "/", end: true },
          { label: t("app.nav.projects"), to: "/projects" },
          { label: t("app.nav.deliveries"), to: "/deliveries" },
          { label: t("app.nav.stats"), to: "/stats" },
          { label: t("app.nav.bugs"), to: "/bugs", ...(openBugs > 0 ? { count: { text: String(openBugs), title: tn("app.nav.bugsOpen", openBugs) } } : {}) },
        ]}
      />
      <div ref={startSlotRef} className={styles.slot} />
      <NavTabs
        label={t("app.nav.helpLabel")}
        tabs={[
          isHelpPage ? { label: t("app.nav.help"), to: "/help", icon: <QuestionIcon />, isIconOnly: true } : { label: t("app.nav.help"), onClick: onHelp, icon: <QuestionIcon />, isIconOnly: true },
        ]}
      />
      <PhoneQrMenu url={phoneUrl} />
      {quotaHold !== null && <QuotaHoldIndicator {...quotaHold} />}
      {!isPhoneOn && <PhoneIndicator onClick={onSettings} />}
      <NotificationCenter {...notify} />
      <NavTabs label={t("settings.nav.open")} tabs={[{ label: t("settings.nav.open"), onClick: onSettings, icon: <GearIcon />, isIconOnly: true }]} />
      {/* One icon that toggles Clair and Sombre, named after the theme it switches to. */}
      <IconButton label={theme === "dark" ? t("app.theme.toLight") : t("app.theme.toDark")} onClick={() => onTheme(theme === "dark" ? "light" : "dark")}>
        {theme === "dark" ? <SunIcon /> : <MoonIcon />}
      </IconButton>
      <div ref={endSlotRef} className={styles.endSlot} />
    </header>
  );
}
