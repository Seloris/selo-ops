import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { exactTokens, formatTokens, TOKEN_KINDS, totalTokens, type Tokens } from "../../sessions/ui/usage.ts";

// `workbench` FR-37, FR-49, `ticket` BR-03: an automatic analysis' tokens (the entry's proposal, the ticket's detail),
// abbreviated as sessions-live FR-35, each kind's exact count for the tooltip; null when the run reports none.
export function intakeTokensText(tokens: Tokens | undefined): { label: string; hint: string } | null {
  if (tokens === undefined) return null;
  const total = totalTokens(tokens);
  const kinds = TOKEN_KINDS.map((kind) => `${t(`sessions.usage.kind.${kind}` as MessageKey)} ${exactTokens(tokens[kind])}`).join(" · ");
  return {
    label: t("workbench.ticket.intakeTokens", { count: formatTokens(total) }),
    hint: t("workbench.ticket.intakeTokensHint", { total: exactTokens(total), kinds }),
  };
}
