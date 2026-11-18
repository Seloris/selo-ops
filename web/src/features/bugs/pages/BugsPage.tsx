import { useState } from "react";
import { useSearchParams } from "react-router";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Toast, type ToastTone } from "../../../shared/ui/Toast.tsx";
import { useProjectsQuery } from "../../projects/data/useProjectsQuery.ts";
import { LaunchFailure, useLaunchSessionMutation } from "../../sessions/data/useLaunchSessionMutation.ts";
import { NewSessionDialog } from "../../sessions/ui/NewSessionDialog.tsx";
import { parsePrefs, PREFS_KEY, type LaunchRequest } from "../../sessions/ui/newSession.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";
import { newSessionBlock } from "../../settings/ui/settingsForm.ts";
import { BugsFailure, useBugsQuery } from "../data/useBugsQuery.ts";
import { useSendBugMutation } from "../data/useSendBugMutation.ts";
import { useSetBugStatusMutation } from "../data/useSetBugStatusMutation.ts";
import { BugDetail, BugGone } from "../ui/BugDetail.tsx";
import { BugList } from "../ui/BugList.tsx";
import { FILTERS, filterBugs, filterCounts, fixAvailability, fixRequestOf, readErrorText, sendAvailability, sendErrorText, staleText, statusErrorText, type Bug, type BugFilter } from "../ui/bugView.ts";
import styles from "./BugsPage.module.css";

interface ToastState {
  id: number;
  title: string;
  hint?: string;
  tone: ToastTone;
}

// bugs FR-01 to FR-06: the monitor's bugs, searched and filtered, beside the one picked, kept in the address (`?bug=`).
export function BugsPage() {
  const query = useBugsQuery();
  const send = useSendBugMutation();
  const setStatus = useSetBugStatusMutation();
  const launch = useLaunchSessionMutation();
  const cliLaunch = useCliLaunchQuery();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<BugFilter>("open");
  const [search, setSearch] = useState("");
  // bugs FR-05: the bug whose fix the « Nouvelle session » window launches.
  const [fixing, setFixing] = useState<Bug | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const projects = useProjectsQuery({ enabled: fixing !== null });
  const selectedId = params.get("bug");
  const select = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id === null) next.delete("bug");
      else next.set("bug", id);
      return next;
    });
  const showToast = (next: Omit<ToastState, "id">) => setToast({ id: Date.now(), ...next });

  const data = query.data;
  const failureCode = (error: Error | null) => (error instanceof BugsFailure ? error.code : null);
  const errorText = readErrorText(failureCode(query.error), query.error instanceof BugsFailure ? query.error.detail : null);
  const selected = data?.bugs.find((b) => b.id === selectedId) ?? null;
  // The send's and the status' outcomes belong to the bug they were for.
  const isForSelected = selected !== null && send.variables === selected.id;
  const isStatusForSelected = selected !== null && setStatus.variables?.id === selected.id;
  const counts = filterCounts(data?.bugs ?? []);
  const shown = filterBugs(data?.bugs ?? [], filter, search);
  const block = newSessionBlock(cliLaunch.data, cliLaunch.isError || cliLaunch.failureCount > 0);

  const copyId = async (id: string) => {
    const isCopied = await copyText(id);
    showToast(isCopied ? { title: t("bugs.toast.copiedId"), tone: "done" } : { title: t("bugs.toast.copyFailed"), tone: "danger" });
  };
  const openFix = (bug: Bug) => {
    launch.reset();
    setFixing(bug);
  };
  // bugs FR-05: the session started closes the window, the bug then reads « lancé »; a failed start keeps it open.
  const startFix = (bug: Bug, { project, folder, command, title, isAutoMode }: LaunchRequest) =>
    launch.mutate(
      { projectId: project.id, body: { folder, command, title, isAutoMode, bugId: bug.id } },
      {
        onSuccess: () => {
          setFixing(null);
          void query.refetch();
          showToast({ title: t("bugs.fix.toast", { project: project.name }), hint: t("bugs.fix.toastHint"), tone: "done" });
        },
      },
    );
  const showAll = () => {
    setFilter("all");
    setSearch("");
  };

  return (
    <div className={styles.page} data-selected={selectedId === null ? undefined : ""}>
      <div className={styles.top}>
        <PageTitle>{t("bugs.page.title")}</PageTitle>
        <p className={styles.sub}>{t("bugs.page.sub")}</p>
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
                  <BugList bugs={shown} selectedId={selectedId} now={now} onSelect={select} />
                )}
              </>
            )}
          </div>
          <div className={styles.detail}>
            {selected !== null ? (
              <BugDetail
                bug={selected}
                now={now}
                availability={sendAvailability(selected, data)}
                isSending={isForSelected && send.isPending}
                sentText={isForSelected && send.isSuccess ? t("bugs.send.sent") : null}
                errorText={isForSelected && send.isError ? sendErrorText(failureCode(send.error)) : null}
                onSend={() => send.mutate(selected.id)}
                fixAvailability={fixAvailability(selected, data.seloOpsProject, block)}
                onFix={() => openFix(selected)}
                isStatusPending={setStatus.isPending}
                statusErrorText={isStatusForSelected && setStatus.isError ? statusErrorText(failureCode(setStatus.error)) : null}
                onStatus={(status) => setStatus.mutate({ id: selected.id, status })}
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
      {fixing && (
        <NewSessionDialog
          projects={projects.data?.projects ?? null}
          error={projects.isError ? projects.error.message || t("bugs.page.errorUnknown") : null}
          folder={data?.seloOpsProject?.folder ?? null}
          preset={{ mode: "simple", card: "quick", isAutonomous: true, request: fixRequestOf(fixing.fixPrompt) }}
          prefs={parsePrefs(readStored(PREFS_KEY))}
          onPrefs={(changed) => writeStored(PREFS_KEY, { ...parsePrefs(readStored(PREFS_KEY)), ...changed })}
          onCopy={copyText}
          launch={{ isPending: launch.isPending, error: launch.error === null ? null : { code: launch.error instanceof LaunchFailure ? launch.error.code : null, message: launch.error.message } }}
          onRecapOpen={() => launch.reset()}
          onLaunch={(request) => startFix(fixing, request)}
          // A start under way finishes in the window: its toast or its error stays seen.
          onClose={() => {
            if (!launch.isPending) setFixing(null);
          }}
        />
      )}
      {toast && (
        <Toast key={toast.id} title={toast.title} tone={toast.tone} duration={toast.hint ? 6_000 : 3_500} closeLabel={t("app.toast.close")} onClose={() => setToast(null)}>
          {toast.hint && <span className={styles.hint}>{toast.hint}</span>}
        </Toast>
      )}
    </div>
  );
}
