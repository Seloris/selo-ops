import type { ComponentProps } from "react";
import styles from "./Button.module.css";

// `data-variant`: what a layout around the button styles it by.
type Look = { variant?: "primary" | "danger" | "quiet" | "ghost"; size?: "md" | "sm" };
const classOf = ({ variant = "quiet", size = "md" }: Look) => `${styles.btn} ${styles[variant]} ${size === "sm" ? styles.sm : ""}`;

export function Button({
  variant = "quiet",
  size = "md",
  type = "button",
  ...props
}: Look & Omit<ComponentProps<"button">, "className">) {
  return <button type={type} className={classOf({ variant, size })} data-variant={variant} {...props} />;
}

// A link drawn as a button: a page or a URL to open, not an action. `aria-disabled` blocks it while keeping it focusable.
export function ButtonLink({ variant = "quiet", size, onClick, ...props }: Look & Omit<ComponentProps<"a">, "className">) {
  const isDisabled = props["aria-disabled"] === true || props["aria-disabled"] === "true";
  return <a className={classOf({ variant, size })} data-variant={variant} onClick={(e) => (isDisabled ? e.preventDefault() : onClick?.(e))} {...props} />;
}
