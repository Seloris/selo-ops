import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { ToastTone } from "../../../shared/ui/Toast.tsx";
import { useMigrationsDoneMutation, useTestQueueMutation } from "../data/useTestQueue.ts";
import { WorkbenchFailure } from "../data/useWorkbench.ts";
import type { TestQueueBusy } from "../ui/TestQueue.tsx";
import type { TestAsk, TestRefusal } from "../ui/TestDialogs.tsx";
import type { TestAction } from "../ui/testQueue.ts";
import { queueErrorText, type LandingEntry } from "../ui/workbenchView.ts";
import { codeOf } from "./useTicketCreation.ts";

const reasonOf = (error: Error) => queueErrorText(codeOf(error), error.message);
const isUntested = (e: LandingEntry) => e.test?.isTested === false;

// `workbench` FR-78 to FR-83: the acts of « File de test » and of « File de merge » beside it: a migration asked about first
// (the api asks nothing), a checkout with changes not committed shown with « Réessayer », any other refusal in a toast.
export function useTestQueueActions(projectId: string, showToast: (title: string, tone: ToastTone, hint?: string) => void) {
  const run = useTestQueueMutation(projectId);
  const done = useMigrationsDoneMutation(projectId);
  const [ask, setAsk] = useState<TestAsk | null>(null);
  const [refusal, setRefusal] = useState<TestRefusal | null>(null);
  // The button clicked: « Relancer le merge » and « Validé » are one call (`TestAction`).
  const [clicked, setClicked] = useState<NonNullable<TestQueueBusy>["action"]>("test");
  const busy: TestQueueBusy = run.isPending ? { action: clicked, worktree: run.variables.worktree } : null;

  const act = (e: LandingEntry, action: "test" | "validate" | "abandon", button: typeof clicked, onDone?: () => void) => {
    setClicked(button);
    run.mutate(
      { action, worktree: e.worktree },
      {
        onSuccess: onDone,
        onError: (error) => {
          if (codeOf(error) === "checkout_dirty" && error instanceof WorkbenchFailure && error.files.length > 0) setRefusal({ action, name: e.worktree, files: error.files, onRetry: () => act(e, action, button, onDone) });
          else showToast(t(`workbench.testQueue.toast.${action}Failed`, { branch: e.worktree, reason: reasonOf(error) }), "danger");
        },
      },
    );
  };
  const askFirst = (kind: TestAsk["kind"], entries: LandingEntry[], migrations: string[], onConfirm: () => void) =>
    setAsk({ kind, names: entries.map((e) => e.worktree), baseBranch: entries[0]?.baseBranch ?? "", migrations, onConfirm });
  const test = (e: LandingEntry, button: "test" | "retest" | "resume") => {
    const go = () => act(e, "test", button);
    // An update run again was asked about at its first click.
    if (button !== "resume" && e.migrations.length > 0) askFirst("test", [e], e.migrations, go);
    else go();
  };

  return {
    ask,
    refusal,
    closeDialogs: () => {
      setAsk(null);
      setRefusal(null);
    },
    busy,
    donePending: done.isPending ? done.variables : null,
    test: (e: LandingEntry) => test(e, "test"),
    // `passes`: a branch never tested left nothing in the database.
    onTaken: (e: LandingEntry, action: Exclude<TestAction, "problem">, passes: number) => {
      if (action === "retest" || action === "resume") test(e, action);
      else if (action === "abandon") askFirst("abandon", [e], passes > 0 ? e.migrations : [], () => act(e, "abandon", action, () => showToast(t("workbench.testQueue.toast.abandoned", { branch: e.worktree, base: e.baseBranch }), "done")));
      else act(e, "validate", action);
    },
    // FR-81: null once sent, else why not, said in the form that keeps the text and its files.
    report: (e: LandingEntry, text: string, attachments: string[]): Promise<string | null> => {
      setClicked("problem");
      return run.mutateAsync({ action: "problem", worktree: e.worktree, text, attachments }).then(() => null, reasonOf);
    },
    mergeUntested: (e: LandingEntry) => {
      const go = () => {
        setClicked("merge-untested");
        run.mutate(
          { action: "merge-untested", worktree: e.worktree },
          {
            onSuccess: (landing) => showToast(t(landing === "queued" ? "workbench.testQueue.toast.mergeQueued" : "workbench.testQueue.toast.mergeStarted", { branch: e.worktree }), "done"),
            onError: (error) => showToast(t("workbench.testQueue.toast.mergeFailed", { branch: e.worktree, reason: reasonOf(error) }), "danger"),
          },
        );
      };
      if (e.migrations.length > 0) askFirst("merge", [e], e.migrations, go);
      else go();
    },
    toQueue: (e: LandingEntry) => {
      setClicked("to-queue");
      run.mutate({ action: "to-queue", worktree: e.worktree }, { onError: (error) => showToast(t("workbench.testChoice.failed", { reason: reasonOf(error) }), "danger") });
    },
    // FR-83: « Lancer le merge » and « Tout merger » on branches never tested, asked first when one has a migration.
    beforeMerge: (entries: LandingEntry[], go: () => void) => {
      const migrations = entries.filter(isUntested).flatMap((e) => e.migrations);
      if (migrations.length > 0) askFirst("merge", entries, migrations, go);
      else go();
    },
    migrationsDone: (branch: string) => done.mutate(branch, { onError: (error) => showToast(t("workbench.testQueue.toast.doneFailed", { reason: reasonOf(error) }), "danger") }),
  };
}
