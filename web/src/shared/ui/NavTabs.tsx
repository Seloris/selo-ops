import type { ReactNode } from "react";
import { NavLink } from "react-router";
import styles from "./NavTabs.module.css";

export interface NavTab {
  label: string;
  to?: string;
  // Instead of an address: opens something over the page (a popup).
  onClick?: () => void;
  // Active only on its exact address (the home page).
  end?: boolean;
  icon?: ReactNode;
  // The icon alone, its label as its name and tooltip (app FR-03).
  isIconOnly?: boolean;
  // A count in a small badge after the label, `title` on hover (app FR-23).
  count?: { text: string; title: string };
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
              {tab.count && (
                <span className={styles.count} title={tab.count.title}>
                  {tab.count.text}
                </span>
              )}
            </>
          );
          return (
            <li key={tab.label}>
              {tab.to ? (
                <NavLink to={tab.to} end={tab.end} className={`${styles.tab} ${tab.isIconOnly ? styles.iconOnly : ""}`} {...named}>
                  {content}
                </NavLink>
              ) : (
                <button type="button" className={`${styles.tab} ${tab.isIconOnly ? styles.iconOnly : ""}`} aria-haspopup="dialog" onClick={tab.onClick} {...named}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
