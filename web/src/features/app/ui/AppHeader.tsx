import type { ComponentProps, Ref } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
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
import type { Space } from "../data/space.ts";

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
  serversCrashed,
  space,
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
  // app FR-03: the crashed servers, in the « Serveurs » tab's badge.
  serversCrashed: number;
  // app FR-38: the space shown, the counts its switch carries, and a click on a space.
  space: { current: Space; codeCount: number; lifeCount: number; onSwitch(space: Space): void };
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
          {t("app.brand.name")}{" "}
          {space.current === "life" ? (
            <span className={styles.lifeSuffix}>{t("app.brand.lifeSuffix")}</span>
          ) : (
            <span className={styles.suffix}>{t(space.current === "apps" ? "app.brand.appsSuffix" : "app.brand.suffix")}</span>
          )}
        </span>
        <span
          className={styles.version}
          title={t(version.built === null ? "app.brand.versionTitle" : "app.brand.versionStaleTitle", { version: version.version, built: version.built ?? "" })}
        >
          {t(version.built === null ? "app.brand.version" : "app.brand.versionStale", { version: version.version, built: version.built ?? "" })}
        </span>
        {update !== null && <UpdateBadge {...update} />}
      </span>
      <SpaceSwitch {...space} />
      {/* app FR-38: Apps has no tabs; in LifeOS, its side column replaces them. */}
      {space.current === "code" && (
        <NavTabs
          label={t("app.nav.label")}
          tabs={[
            { label: t("app.nav.live"), to: "/", end: true },
            { label: t("app.nav.projects"), to: "/projects" },
            { label: t("app.nav.servers"), to: "/servers", count: serversCrashed, countTitle: t("app.nav.serversCrashed", { count: serversCrashed }) },
            { label: t("app.nav.deliveries"), to: "/deliveries" },
            { label: t("app.nav.stats"), to: "/stats" },
          ]}
        />
      )}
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

// app FR-38: « Apps · Code · LifeOS », the current space highlighted; « Code » carries in amber the sessions « à traiter »
// while Apps or LifeOS is shown, « LifeOS » its to-dos late or due today, neutral; none at 0.
function SpaceSwitch({ current, codeCount, lifeCount, onSwitch }: { current: Space; codeCount: number; lifeCount: number; onSwitch(space: Space): void }) {
  const button = (space: Space, label: string, count: number, countTitle: string, isWarn: boolean) => (
    <button type="button" className={styles.space} aria-pressed={current === space} onClick={() => onSwitch(space)}>
      {label}
      {count > 0 && (
        <span className={isWarn ? `${styles.spaceCount} ${styles.spaceWarn}` : styles.spaceCount} title={countTitle}>
          {count}
        </span>
      )}
    </button>
  );
  return (
    <span className={styles.spaces} role="group" aria-label={t("app.space.label")}>
      {button("apps", t("app.space.apps"), 0, "", false)}
      {button("code", t("app.space.code"), current === "code" ? 0 : codeCount, t("app.space.codeCount", { count: codeCount }), true)}
      {button("life", t("app.space.life"), lifeCount, t("app.space.lifeCount", { count: lifeCount }), false)}
    </span>
  );
}
