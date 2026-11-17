import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { Tag } from "./Tag.tsx";
import styles from "./NavTabs.module.css";

export interface NavTab {
  label: string;
  // No address and no action: a page not built yet, shown dimmed with its note.
  to?: string;
  // Instead of an address: opens something over the page (a popup).
  onClick?: () => void;
  // Active only on its exact address (the home page).
  end?: boolean;
  icon?: ReactNode;
  // The icon alone, its label as its name and tooltip (app FR-03).
  isIconOnly?: boolean;
  note?: string;
}

// Links between pages; the current one stands out on a neutral fill.
export function NavTabs({ label, tabs }: { label: string; tabs: NavTab[] }) {
  return (
    <nav aria-label={label}>
      <ul className={styles.tabs}>
        {tabs.map((tab) => {
          const named = tab.isIconOnly ? { "aria-label": tab.label, title: tab.label } : {};
          const content = tab.isIconOnly ? (
            tab.icon
          ) : (
            <>
              {tab.icon}
              {tab.label}
            </>
          );
          return (
            <li key={tab.label}>
              {tab.to ? (
                <NavLink to={tab.to} end={tab.end} className={`${styles.tab} ${tab.isIconOnly ? styles.iconOnly : ""}`} {...named}>
                  {content}
                </NavLink>
              ) : tab.onClick ? (
                <button type="button" className={`${styles.tab} ${tab.isIconOnly ? styles.iconOnly : ""}`} aria-haspopup="dialog" onClick={tab.onClick} {...named}>
                  {content}
                </button>
              ) : (
                <span className={`${styles.tab} ${styles.disabled}`}>
                  {tab.icon}
                  {tab.label}
                  {tab.note && <Tag>{tab.note}</Tag>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
