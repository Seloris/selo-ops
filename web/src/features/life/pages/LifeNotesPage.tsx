import { useDeferredValue, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { LifeError, useNotesQuery, useSetVaultMutation } from "../data/useLife.ts";
import { Empty, Muted, NoteRow, Section } from "../ui/LifeParts.tsx";
import { ageOf, notePath, refusalText } from "../ui/lifeView.ts";
import { VaultForm } from "../ui/VaultForm.tsx";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

// `life-notes` FR-01: the vault's folder to choose, then its notes, the latest first, filtered on title and text.
export function LifeNotesPage() {
  const page = useLifePage();
  const { life } = page;
  const [filter, setFilter] = useState("");
  const q = useDeferredValue(filter.trim());
  const [isChanging, setChanging] = useState(false);
  const setVault = useSetVaultMutation();
  const isSet = life.vault.state !== "none";
  const notes = useNotesQuery(q, isSet);
  const vaultError = setVault.error === null ? null : refusalText(setVault.error instanceof LifeError ? setVault.error.code : null, setVault.error.message);
  const save = (path: string) => setVault.mutate(path, { onSuccess: () => setChanging(false) });

  if (!isSet)
    return (
      <Section title={t("life.notes.choose")}>
        <VaultForm path="" isPending={setVault.isPending} error={vaultError} onSave={save} />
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
      {isChanging ? (
        <VaultForm path={life.vault.path ?? ""} isPending={setVault.isPending} error={vaultError} onSave={save} onCancel={() => setChanging(false)} />
      ) : (
        <div className={styles.actions}>
          <span className={styles.mono}>{life.vault.path}</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setVault.reset();
              setChanging(true);
            }}
          >
            {t("life.notes.change")}
          </Button>
        </div>
      )}
    </Section>
  );
}
