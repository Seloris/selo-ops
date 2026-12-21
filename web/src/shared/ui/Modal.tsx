import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "./Button.tsx";
import { IconButton } from "./IconButton.tsx";
import { CloseIcon, CollapseIcon, ExpandIcon } from "./icons.tsx";
import styles from "./Modal.module.css";

// A large native dialog over the page, open while mounted: Échap, « Fermer » or a click on the backdrop closes it.
// `subtitle` sits under the title, `aside` before « Fermer ». `size="wide"` gives a tall, wide box whose body has no padding
// and does not scroll, for a view that lays out and scrolls its own panes; `size="full"`, that box over the whole screen.
// `footer` stays at the bottom of the box while the body scrolls. `inline` shows it without modality, no backdrop, filling
// its positioned parent: the page stays usable around it, and the page handles Échap. With `fullscreen` labels, an icon button beside « Fermer » fills the screen with it (the browser's too); Échap then leaves the full screen first.
export function Modal({
  title,
  closeLabel,
  subtitle,
  aside,
  size = "md",
  width,
  fullscreen,
  footer,
  inline = false,
  isTitleWrapped = false,
  onClose,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  aside?: ReactNode;
  size?: "md" | "wide" | "full";
  // The box's own width in px, in place of its size's (still within the screen).
  width?: number;
  closeLabel: string;
  fullscreen?: { enter: string; exit: string };
  footer?: ReactNode;
  inline?: boolean;
  // At phone width, the title on a line of its own, the buttons under it.
  isTitleWrapped?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [isFull, setFull] = useState(false);
  const titleId = useId();
  // Where the press began: a text selection dragged out onto the backdrop must not close the dialog.
  const pressTarget = useRef<EventTarget | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) {
      if (inline) dialog.show();
      else dialog.showModal();
    }
  }, [inline]);

  // A phone's on-screen keyboard shrinks only the visual viewport: at phone width the box follows it (--vvh, --vvt in
  // Modal.module.css), so its footer stays in sight above the keyboard.
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = ref.current;
    if (!viewport || !dialog) return;
    const fit = () => {
      dialog.style.setProperty("--vvh", `${viewport.height}px`);
      dialog.style.setProperty("--vvt", `${viewport.offsetTop}px`);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);

  // The browser's own Échap leaves its full screen: the dialog follows, and the other way round. Only the dialog's own
  // full screen: a page already full screen under it (sessions-live FR-37) stays so.
  useEffect(() => {
    const onChange = () => {
      if (document.fullscreenElement !== ref.current) setFull(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (!isFull && document.fullscreenElement === ref.current) void document.exitFullscreen().catch(() => undefined);
  }, [isFull]);
  const toggleFull = () => {
    if (isFull) return setFull(false);
    setFull(true);
    void ref.current?.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <dialog
      ref={ref}
      className={inline ? `${styles.modal} ${styles.inline}` : styles.modal}
      aria-labelledby={titleId}
      onClose={(event) => {
        // A dialog nested in this one (a confirmation, a form) closes alone: its event bubbles here in React.
        if (event.target !== event.currentTarget) return;
        // The dialog unmounts on close: leave its full screen now, not in an effect that will never run.
        if (document.fullscreenElement === ref.current) void document.exitFullscreen().catch(() => undefined);
        onClose();
      }}
      onCancel={(event) => {
        // Échap in the full screen only leaves it.
        if (event.target !== event.currentTarget || !isFull) return;
        event.preventDefault();
        setFull(false);
      }}
      onPointerDown={(event) => {
        pressTarget.current = event.target;
      }}
      onClick={(event) => {
        // Pressed and released on the dialog itself, outside its box: a click on the backdrop.
        if (!inline && event.target === event.currentTarget && pressTarget.current === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div
        className={[styles.box, size === "md" ? "" : styles.wide, isFull || size === "full" ? styles.full : ""].filter(Boolean).join(" ")}
        style={width === undefined ? undefined : ({ "--box-w": `${width}px` } as CSSProperties)}
      >
        <div className={isTitleWrapped ? `${styles.head} ${styles.titleWrapped}` : styles.head}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
          </div>
          {aside}
          {fullscreen && (
            <span className={styles.fullscreen}>
              <IconButton label={isFull ? fullscreen.exit : fullscreen.enter} aria-pressed={isFull} onClick={toggleFull}>
                {isFull ? <CollapseIcon /> : <ExpandIcon />}
              </IconButton>
            </span>
          )}
          <Button size="sm" onClick={() => ref.current?.close()}>
            <CloseIcon />
            {closeLabel}
          </Button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.foot}>{footer}</div>}
      </div>
    </dialog>
  );
}
