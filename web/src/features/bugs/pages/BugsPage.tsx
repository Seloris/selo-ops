import { useSearchParams } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { useBugsQuery } from "../data/useBugsQuery.ts";
import { useSendBugMutation } from "../data/useSendBugMutation.ts";
import { BugDetail, BugGone } from "../ui/BugDetail.tsx";
import { BugList } from "../ui/BugList.tsx";
import { sendAvailability, sendErrorText } from "../ui/bugView.ts";
import styles from "./BugsPage.module.css";

// bugs FR-01 to FR-03: the monitor's bugs beside the one picked, kept in the address (`?bug=`).
export function BugsPage() {
  const query = useBugsQuery();
  const send = useSendBugMutation();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("bug");
  const select = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id === null) next.delete("bug");
      else next.set("bug", id);
      return next;
    });

  const data = query.data;
  const errorText = query.error?.message || t("bugs.page.errorUnknown");
  const selected = data?.bugs.find((b) => b.id === selectedId) ?? null;
  // The send's outcome belongs to the bug it was for.
  const isForSelected = selected !== null && send.variables === selected.id;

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
          <ErrorMessage>{t("bugs.page.error", { message: errorText })}</ErrorMessage>
          <Button size="sm" onClick={() => void query.refetch()}>
            {t("bugs.page.retry")}
          </Button>
        </div>
      ) : (
        <main className={styles.content}>
          {query.isError && (
            <div className={styles.stale}>
              <ErrorMessage>{t("bugs.page.stale", { message: errorText })}</ErrorMessage>
            </div>
          )}
          <div className={styles.list}>
            {data.bugs.length === 0 ? <EmptyState>{t("bugs.page.empty")}</EmptyState> : <BugList bugs={data.bugs} selectedId={selectedId} now={now} onSelect={select} />}
          </div>
          <div className={styles.detail}>
            {selected !== null ? (
              <BugDetail
                bug={selected}
                now={now}
                availability={sendAvailability(selected, data)}
                isSending={isForSelected && send.isPending}
                sentText={isForSelected && send.isSuccess ? t("bugs.send.sent") : null}
                errorText={isForSelected && send.isError ? sendErrorText(send.error.message) : null}
                onSend={() => send.mutate(selected.id)}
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
    </div>
  );
}
