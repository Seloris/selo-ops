import { useDeferredValue, useState } from "react";
import { useOpenSettings } from "../../../shared/lib/appHeader.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { vaultFoldersOf } from "../../settings/ui/settingsForm.ts";
import { LifeError, useNotesQuery } from "../data/useLife.ts";
import { Empty, Muted, NoteRow, Section } from "../ui/LifeParts.tsx";
import { ageOf, notePath, refusalText } from "../ui/lifeView.ts";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

// `life-notes` FR-01: with no vault, « Réglages » to set it; then its notes, the latest first, filtered on title and
// text, and the vault's `LifeOS` folder with « Changer », which opens « Réglages » too.
export function LifeNotesPage() {
  const page = useLifePage();
  const { life } = page;
  const openSettings = useOpenSettings();
  const [filter, setFilter] = useState("");
  const q = useDeferredValue(filter.trim());
  const isSet = life.vault.state !== "none";
  const notes = useNotesQuery(q, isSet);

  if (!isSet)
    return (
      <Section title={t("life.notes.title")}>
        <Empty>{t("life.notes.noVault")}</Empty>
        <div className={styles.actions}>
          <Button size="sm" variant="primary" onClick={openSettings}>
            {t("life.notes.openSettings")}
          </Button>
        </div>
      </Section>
    );
  return (
    <Section
      title={
        <>
          {t("life.notes.title")} <Muted>{life.counts.notes ?? ""}</Muted>
        </>
      }
      end={
        <Button size="sm" onClick={() => page.openNote(null)}>
          {t("life.notes.new")}
        </Button>
      }
    >
      <SearchInput value={filter} placeholder={t("life.notes.filter")} aria-label={t("life.notes.filter")} onChange={(e) => setFilter(e.target.value)} />
      <div className={styles.list}>
        {notes.data === undefined ? (
          notes.isError ? (
            <ErrorMessage>{refusalText(notes.error instanceof LifeError ? notes.error.code : null, notes.error.message)}</ErrorMessage>
          ) : (
            <LoadingState>{t("life.page.loading")}</LoadingState>
          )
        ) : notes.data.length === 0 ? (
          <Empty>{t("life.notes.none")}</Empty>
        ) : (
          notes.data.map((n) => <NoteRow key={n.path} to={notePath(n.path)} title={n.title} filing={n.filing} age={t("life.note.modified", { age: ageOf(n.modifiedAt, page.now) })} places={life} />)
        )}
      </div>
      <div className={styles.actions}>
        <span className={styles.mono}>{vaultFoldersOf(life.vault.path ?? "")?.lifeOS}</span>
        <Button size="sm" variant="ghost" onClick={openSettings}>
          {t("life.notes.change")}
        </Button>
      </div>
    </Section>
  );
}
