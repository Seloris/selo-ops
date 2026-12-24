import { useRouteError } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { isMissingChunk } from "../../../shared/lib/staleChunk.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { Panel } from "../../../shared/ui/Panel.tsx";
import styles from "./PageError.module.css";

// app FR-46: in place of a page that cannot show, under the header while the shell itself stands.
export function PageError() {
  const isNewVersion = isMissingChunk(useRouteError());
  return (
    <main className={styles.page}>
      <Panel>
        <PageTitle>{t(isNewVersion ? "app.pageError.newVersionTitle" : "app.pageError.title")}</PageTitle>
        {isNewVersion ? <p className={styles.text}>{t("app.pageError.newVersion")}</p> : <ErrorMessage>{t("app.pageError.unknown")}</ErrorMessage>}
        <div>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t("app.pageError.reload")}
          </Button>
        </div>
      </Panel>
    </main>
  );
}
