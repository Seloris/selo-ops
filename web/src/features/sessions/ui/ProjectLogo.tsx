import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { floatingPlace } from "../../../shared/lib/floatingPlace.ts";
import { useCloseOnMove } from "../../../shared/lib/useCloseOnMove.ts";
import { useCloseOnOutsidePress } from "../../../shared/lib/useCloseOnOutsidePress.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CloseIcon, WarningIcon } from "../../../shared/ui/icons.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { BLACK, isLowContrast, LOGO_PALETTE, logoOf, savedOf, textOf, WHITE, type Logo, type SavedLogo } from "./projectLogo.ts";
import styles from "./ProjectLogo.module.css";

const SIZE = { xs: styles.xs, md: "", xl: styles.xl } as const;

// sessions-live FR-118: a project's initials on its colour; `xs` before its name on a row of « Fermées » or « Archivées ».
export function LogoTile({ logo, size = "md", name }: { logo: Logo; size?: keyof typeof SIZE; name?: string }) {
  const style = { "--logo-bg": logo.background, "--logo-fg": logo.foreground } as CSSProperties;
  return (
    <span className={`${styles.tile} ${SIZE[size]}`} style={style} title={name} aria-hidden="true">
      {logo.initials}
    </span>
  );
}

type TextMode = "auto" | "white" | "black" | "custom";
const INITIALS = /^[\p{L}\p{N}]{1,2}$/u;
const modeOf = (foreground: string | null): TextMode => (foreground === null ? "auto" : foreground.toLowerCase() === WHITE ? "white" : foreground.toLowerCase() === BLACK ? "black" : "custom");

// sessions-live FR-119: the header's logo tile, which opens the editor below it on a click. `onSave` resolves once
// saved (null: back to the default logo), rejects with the message to show.
export function LogoEditor({ name, saved, isSaving, onSave }: { name: string; saved: SavedLogo | undefined; isSaving: boolean; onSave: (logo: SavedLogo | null) => Promise<void> }) {
  const [isOpen, setOpen] = useState(false);
  const shown = logoOf(name, saved);
  const label = t("sessions.logo.title", { project: name });
  return (
    <span className={styles.anchor}>
      <button type="button" className={styles.trigger} aria-label={label} title={t("sessions.logo.edit", { project: name })} aria-expanded={isOpen} onClick={() => setOpen((o) => !o)}>
        <LogoTile logo={shown} />
      </button>
      {isOpen && <LogoPopover name={name} saved={saved} isSaving={isSaving} label={label} onSave={onSave} onClose={() => setOpen(false)} />}
    </span>
  );
}

function LogoPopover({ name, saved, isSaving, label, onSave, onClose }: { name: string; saved: SavedLogo | undefined; isSaving: boolean; label: string; onSave: (logo: SavedLogo | null) => Promise<void>; onClose: () => void }) {
  const fallback = logoOf(name, undefined);
  const [initials, setInitials] = useState(saved?.initials ?? fallback.initials);
  const [background, setBackground] = useState(saved?.background ?? fallback.background);
  const [foreground, setForeground] = useState<string | null>(saved?.foreground ?? null);
  // Its own state: « Autre… » may start on white or black and must stay « Autre… ».
  const [mode, setMode] = useState<TextMode>(modeOf(saved?.foreground ?? null));
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const initialsId = useId();
  const [place, setPlace] = useState<CSSProperties | undefined>(undefined);

  // In the top layer, under the tile (above it when the room below is short), whole in the window: neither the list's
  // scrolling column nor a later block clips or covers it.
  useLayoutEffect(() => {
    const panel = ref.current;
    const rect = panel?.parentElement?.getBoundingClientRect();
    if (!panel || rect === undefined) return;
    panel.showPopover();
    setPlace(floatingPlace(rect, { width: panel.offsetWidth, height: panel.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, "start", 8));
    // Not `autoFocus`: it would scroll the list to the field before the panel is placed, and the scroll closes it.
    panel.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
  }, []);
  useCloseOnMove(true, ref, onClose);
  // The group's backdrop-filter traps a fixed overlay inside it: a press anywhere outside closes instead.
  useCloseOnOutsidePress(true, (target) => ref.current?.parentElement?.contains(target) ?? true, onClose);

  // Échap closes it too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const draft: Logo = { initials, background, foreground: foreground ?? textOf(background) };
  const isValid = INITIALS.test(initials);
  const onMode = (next: TextMode) => {
    setMode(next);
    setForeground(next === "auto" ? null : next === "white" ? WHITE : next === "black" ? BLACK : (foreground ?? textOf(background)));
  };
  const save = () => {
    setError(null);
    onSave(savedOf(name, { initials, background, foreground })).then(onClose, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  };

  return (
    <div ref={ref} className={styles.popover} style={place} popover="manual" role="dialog" aria-label={label}>
      <div className={styles.head}>
        <b>{label}</b>
        <IconButton label={t("sessions.logo.close")} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className={styles.preview}>
        <LogoTile logo={draft} size="xl" />
        <div className={styles.previewText}>
          <span className={styles.mini}>
            <LogoTile logo={draft} />
            <b>{name}</b>
          </span>
          <span className={styles.hint}>{t("sessions.logo.preview")}</span>
        </div>
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={initialsId}>
          {t("sessions.logo.initials")}
        </label>
        <input
          id={initialsId}
          className={styles.initials}
          value={initials}
          maxLength={2}
          aria-invalid={!isValid}
          onChange={(e) => setInitials(e.target.value.replace(/\s/g, "").toUpperCase())}
        />
        <span className={styles.hint}>{isValid ? t("sessions.logo.initialsHint") : t("sessions.logo.initialsInvalid")}</span>
      </div>
      <div className={styles.field}>
        <span className={styles.label}>{t("sessions.logo.background")}</span>
        <div className={styles.swatches}>
          {LOGO_PALETTE.map((hex, i) => (
            <button
              key={hex}
              type="button"
              className={styles.swatch}
              style={{ "--swatch": `var(--logo-${i + 1})` } as CSSProperties}
              aria-label={hex}
              title={hex}
              aria-pressed={background.toLowerCase() === hex}
              onClick={() => setBackground(hex)}
            />
          ))}
          <label className={`${styles.swatch} ${styles.custom}`} title={t("sessions.logo.otherColour")}>
            +
            <input type="color" className={styles.colour} aria-label={t("sessions.logo.otherColour")} value={background.toLowerCase()} onChange={(e) => setBackground(e.target.value)} />
          </label>
        </div>
        <span className={styles.hex}>
          <span className={styles.hexDot} style={{ background }} />
          <span className={styles.mono}>{background.toLowerCase()}</span>
        </span>
      </div>
      <div className={styles.field}>
        <span className={styles.label}>{t("sessions.logo.text")}</span>
        <div className={styles.textRow}>
          <Segmented
            label={t("sessions.logo.text")}
            value={mode}
            onChange={onMode}
            options={[
              { value: "auto", label: t("sessions.logo.textAuto") },
              { value: "white", label: t("sessions.logo.textWhite") },
              { value: "black", label: t("sessions.logo.textBlack") },
              { value: "custom", label: t("sessions.logo.textOther") },
            ]}
          />
          {mode === "custom" && <input type="color" className={styles.textColour} aria-label={t("sessions.logo.textOther")} value={draft.foreground.toLowerCase()} onChange={(e) => setForeground(e.target.value)} />}
        </div>
        {isLowContrast({ initials, background, foreground }) ? (
          <span className={styles.warning}>
            <WarningIcon />
            {t("sessions.logo.lowContrast")}
          </span>
        ) : (
          <span className={styles.hint}>{t("sessions.logo.textHint")}</span>
        )}
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.foot}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setInitials(fallback.initials);
            setBackground(fallback.background);
            setForeground(null);
            setMode("auto");
          }}
        >
          {t("sessions.logo.reset")}
        </Button>
        <span className={styles.spacer} />
        <Button size="sm" variant="quiet" onClick={onClose}>
          {t("sessions.logo.cancel")}
        </Button>
        <Button size="sm" variant="primary" disabled={!isValid || isSaving} onClick={save}>
          {t("sessions.logo.save")}
        </Button>
      </div>
    </div>
  );
}
