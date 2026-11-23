import { useState } from "react";
import { useSearchParams } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { BugsFailure, useBugsQuery } from "../data/useBugsQuery.ts";
import { useDeleteBugMutation } from "../data/useDeleteBugMutation.ts";
import { useOpenBugsFolderMutation } from "../data/useOpenBugsFolderMutation.ts";
import { useSetBugStatusMutation } from "../data/useSetBugStatusMutation.ts";
import { BugDetail, BugGone } from "../ui/BugDetail.tsx";
import { useHandOffMutation, WorkbenchFailure } from "../../workbench/data/useWorkbench.ts";
import { devLaunchDefaultsOf, type DevLaunch } from "../../workbench/ui/devLaunch.ts";
import { errorText as handOffErrorText } from "../../workbench/ui/workbenchView.ts";
import { BugList } from "../ui/BugList.tsx";
import { deleteErrorText, FILTERS, filterBugs, folderErrorText, filterCounts, fixAvailability, fixTextOf, readErrorText, staleText, statusErrorText, type Bug, type BugFilter } from "../ui/bugView.ts";
import styles from "./BugsPage.module.css";

interface ToastState {
  id: number;
  title: string;
  hint?: string;
  tone: ToastTone;
}

// bugs FR-01 to FR-09: the monitor's bugs, searched and filtered, beside the one picked, kept in the address (`?bug=`).
export function BugsPage() {
  const query = useBugsQuery();
  const setStatus = useSetBugStatusMutation();
  const cliLaunch = useCliLaunchQuery();
  // `workbench` FR-53: the presets of the fix buttons' menu.
  const launchDefaults = devLaunchDefaultsOf(cliLaunch.data);
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<BugFilter>("open");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const openFolder = useOpenBugsFolderMutation();
  const remove = useDeleteBugMutation();
  // bugs FR-09: the bug whose deletion the confirmation asks.
  const [deleting, setDeleting] = useState<Bug | null>(null);
  const selectedId = params.get("bug");
  const select = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id === null) next.delete("bug");
      else next.set("bug", id);
      return next;
    });
  const showToast = (next: Omit<ToastState, "id">) => setToast((prev) => ({ id: (prev?.id ?? 0) + 1, ...next }));

  const data = query.data;
  // bugs FR-05: every fix handed to Selo Ops' own project's dev agent (`dev-agent` BR-10).
  const handOff = useHandOffMutation(data?.seloOpsProject?.id ?? null);
  const failureCode = (error: Error | null) => (error instanceof BugsFailure ? error.code : null);
  const errorText = readErrorText(failureCode(query.error), query.error instanceof BugsFailure ? query.error.detail : null);
  const selected = data?.bugs.find((b) => b.id === selectedId) ?? null;
  // The status' outcome belongs to the bug it was for.
  const isStatusForSelected = selected !== null && setStatus.variables?.id === selected.id;
  const counts = filterCounts(data?.bugs ?? []);
  const shown = filterBugs(data?.bugs ?? [], filter, search);
  const block = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);

  const copyId = async (id: string) => {
    const isCopied = await copyText(id);
    showToast(isCopied ? { title: t("bugs.toast.copiedId"), tone: "done" } : { title: t("bugs.toast.copyFailed"), tone: "danger" });
  };
  // bugs FR-08: a folder that cannot be opened says why in a toast.
  // bugs FR-05: the fix handed to the dev agent, which starts it as its child; the bug turns « lancé » at its start.
  const handFix = (bug: Bug, launch: DevLaunch | undefined) =>
    handOff.mutate(
      { request: fixTextOf(bug), origin: { kind: "bug", key: bug.id }, ...(launch === undefined ? {} : { launch }) },
      {
        onSuccess: () => showToast({ title: t("bugs.fix.toast"), hint: t("bugs.fix.toastHint"), tone: "done" }),
        onError: (error) => showToast({ title: t("bugs.fix.failed", { reason: handOffErrorText(error instanceof WorkbenchFailure ? error.code : null) }), tone: "danger" }),
      },
    );
  const openBugsFolder = () => openFolder.mutate(undefined, { onError: (error) => showToast({ title: folderErrorText(failureCode(error)), tone: "danger" }) });
  // bugs FR-09: the bug deleted closes the window and its detail; a failed deletion keeps both, its error in the window.
  const deleteBug = (bug: Bug) =>
    remove.mutate(bug.id, {
      onSuccess: () => {
        setDeleting(null);
        select(null);
        showToast({ title: t("bugs.delete.toast"), tone: "done" });
      },
    });
  const showAll = () => {
    setFilter("all");
    setSearch("");
  };

  return (
    <div className={styles.page} data-selected={selectedId === null ? undefined : ""}>
      <div className={styles.top}>
        <PageTitle>{t("bugs.page.title")}</PageTitle>
        <p className={styles.sub}>{t("bugs.page.sub")}</p>
        <span className={styles.folder}>
          <Button size="sm" variant="quiet" title={t("bugs.folder.title")} disabled={openFolder.isPending} onClick={openBugsFolder}>
            {t("bugs.folder.button")}
          </Button>
        </span>
      </div>
      {query.isPending ? (
        <LoadingState>{t("bugs.page.loading")}</LoadingState>
      ) : !data ? (
        <div className={styles.error}>
          <ErrorMessage>{errorText}</ErrorMessage>
          <Button size="sm" onClick={() => void query.refetch()}>
            {t("bugs.page.retry")}
          </Button>
        </div>
      ) : (
        <main className={styles.content}>
          {query.isError && (
            <div className={styles.stale}>
              <ErrorMessage>{staleText(failureCode(query.error))}</ErrorMessage>
            </div>
          )}
          <div className={styles.list}>
            {data.skippedFiles.length > 0 && (
              <p className={styles.skipped}>{tn("bugs.page.skipped", data.skippedFiles.length, { files: data.skippedFiles.join(", ") })}</p>
            )}
            {data.bugs.length === 0 ? (
              <EmptyState>{t("bugs.page.empty")}</EmptyState>
            ) : (
              <>
                <div className={styles.tools}>
                  <SearchInput placeholder={t("bugs.filter.search")} aria-label={t("bugs.filter.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
                  <div className={styles.filters}>
                    <Segmented
                      label={t("bugs.filter.label")}
                      options={FILTERS.map((f) => ({ value: f, label: t("bugs.filter.option", { label: t(`bugs.filter.${f}`), count: counts[f] }) }))}
                      value={filter}
                      onChange={setFilter}
                    />
                  </div>
                </div>
                {shown.length === 0 ? (
                  <div className={styles.none}>
                    <EmptyState>{search.trim() === "" ? t("bugs.filter.noneStatus") : t("bugs.filter.none", { query: search.trim() })}</EmptyState>
                    <Button size="sm" variant="ghost" onClick={showAll}>
                      {t("bugs.filter.showAll")}
                    </Button>
                  </div>
                ) : (
                  <BugList
                    bugs={shown}
                    selectedId={selectedId}
                    now={now}
                    fix={{ availabilityOf: (bug) => fixAvailability(bug, data.seloOpsProject, block), isPending: handOff.isPending, launchDefaults, onFix: handFix }}
                    onSelect={select}
                  />
                )}
              </>
            )}
          </div>
          <div className={styles.detail}>
            {selected !== null ? (
              <BugDetail
                bug={selected}
                now={now}
                fixAvailability={fixAvailability(selected, data.seloOpsProject, block)}
                onFix={(launch) => handFix(selected, launch)}
                launchDefaults={launchDefaults}
                isFixPending={handOff.isPending}
                manage={{
                  isStatusPending: setStatus.isPending,
                  statusErrorText: isStatusForSelected && setStatus.isError ? statusErrorText(failureCode(setStatus.error)) : null,
                  onStatus: (status) => setStatus.mutate({ id: selected.id, status }),
                  onDelete: () => {
                    remove.reset();
                    setDeleting(selected);
                  },
                }}
                onCopyId={() => void copyId(selected.sessionId)}
                onBack={() => select(null)}
              />
            ) : selectedId !== null ? (
              <BugGone onBack={() => select(null)} />
            ) : (
              data.bugs.length > 0 && <EmptyState>{t("bugs.detail.choose")}</EmptyState>
            )}
          </div>
        </main>
      )}
      <ConfirmDialog
        isOpen={deleting !== null}
        title={t("bugs.delete.title")}
        message={t("bugs.delete.message", { title: deleting?.title ?? "" })}
        confirmLabel={t("bugs.delete.button")}
        cancelLabel={t("bugs.delete.cancel")}
        isPending={remove.isPending}
        error={remove.isError ? deleteErrorText(failureCode(remove.error)) : null}
        onConfirm={() => {
          if (deleting) deleteBug(deleting);
        }}
        onCancel={() => setDeleting(null)}
      />
      {toast && (
        <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={toast.hint ? 6_000 : 3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)}>
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </div>
  );
}
