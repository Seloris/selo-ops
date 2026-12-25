import { Button } from "../../../shared/ui/Button.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import type { InstanceWait } from "../data/sessionView.ts";
import { handOverOf } from "./instanceText.ts";

// What the page knows of a session's « Tu peux prendre la main ».
export interface HandOverState {
  isPending: boolean;
  // Another session's is on its way.
  isBlocked: boolean;
  // The last refusal, in words.
  error: string | null;
  onHandOver: () => void;
}

// sessions-live FR-257, workbench FR-85: the button that gives a waiting session the instance, or puts it first.
export function InstanceHandOver({ wait, state }: { wait: InstanceWait; state: HandOverState }) {
  const handOver = handOverOf(wait);
  if (handOver === null) return null;
  return (
    <Button
      size="sm"
      variant={wait.isForPerson ? "primary" : "quiet"}
      disabled={state.isPending || state.isBlocked || handOver.blocked !== null}
      aria-busy={state.isPending}
      title={handOver.blocked ?? handOver.hint ?? undefined}
      onClick={state.onHandOver}
    >
      {state.isPending && <StatusDot tone="pulse" />}
      {handOver.label}
    </Button>
  );
}
