import { useEffect, useRef } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { FolderIcon } from "../../../shared/ui/icons.tsx";
import { List } from "../../../shared/ui/List.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import styles from "./FolderBrowser.module.css";

// projects FR-44: the folders of one folder, in the window that asked for one: entered by a click, « Remonter » up to the
// drives, « Choisir ce dossier » the one shown.
export function FolderBrowser({
  titleId,
  list,
  isReading,
  error,
  onGo,
  onChoose,
  onCancel,
}: {
  titleId: string;
  // null until the first folder is read.
  list: components["schemas"]["FolderList"] | null;
  isReading: boolean;
  // Why the last folder asked cannot be shown, in the page's words.
  error: string | null;
  // The folder to list; empty, the drives.
  onGo(path: string): void;
  onChoose(path: string): void;
  onCancel(): void;
}) {
  const pathRef = useRef<HTMLParagraphElement>(null);
  const path = list?.path;
  const parent = list?.parent ?? null;

  // The name clicked is gone with its list: the focus follows to the folder now shown.
  useEffect(() => {
    if (path !== undefined) pathRef.current?.focus();
  }, [path]);

  return (
    <div className={styles.browser}>
      <h2 id={titleId}>{t("projects.folders.title")}</h2>
      {list !== null && (
        <>
          <div className={styles.head}>
            <p ref={pathRef} className={styles.path} tabIndex={-1}>
              {list.path || t("projects.folders.drives")}
            </p>
            <Button size="sm" disabled={parent === null || isReading} onClick={() => parent !== null && onGo(parent)}>
              {t("projects.folders.up")}
            </Button>
          </div>
          <div key={list.path} className={styles.scroll} aria-busy={isReading}>
            {list.folders.length === 0 ? (
              <p className={styles.note}>{t("projects.folders.empty")}</p>
            ) : (
              <List>
                {list.folders.map((folder) => (
                  <li key={folder.path}>
                    <button type="button" className={styles.folder} onClick={() => onGo(folder.path)}>
                      <FolderIcon />
                      <span className={styles.name}>{folder.name}</span>
                    </button>
                  </li>
                ))}
              </List>
            )}
          </div>
          {list.isCut && <p className={styles.note}>{t("projects.folders.cut", { count: list.folders.length })}</p>}
        </>
      )}
      {isReading && list === null && <LoadingState>{t("projects.folders.reading")}</LoadingState>}
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.actions}>
        <Button variant="quiet" onClick={onCancel}>
          {t("projects.folders.cancel")}
        </Button>
        <Button variant="primary" disabled={!path || isReading} onClick={() => path && onChoose(path)}>
          {t("projects.folders.choose")}
        </Button>
      </div>
    </div>
  );
}
