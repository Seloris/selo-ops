// `life-project` FR-02: what the « Bloc-notes » heading reads; `idle` and `editing` read nothing.
export type ScratchpadState = "idle" | "editing" | "saving" | "saved" | "failed";

// `life-project` FR-02: the « Bloc-notes »' saves, one at a time, always of the field's latest text, so that an older
// text never lands after a newer one. Leaving the page sends at once, whatever is in flight: the page will not wait.
export function createScratchpadSaver(saved: string, send: (text: string, isLeaving: boolean) => Promise<unknown>, onState: (state: ScratchpadState) => void) {
  let latest = saved;
  let confirmed = saved;
  let isSending = false;
  let isQueued = false;
  const flush = (isLeaving = false): void => {
    if (latest === confirmed) return;
    if (isSending && !isLeaving) {
      isQueued = true;
      return;
    }
    const text = latest;
    isSending = true;
    onState("saving");
    const settle = (state: ScratchpadState) => {
      isSending = false;
      if (isQueued) {
        isQueued = false;
        if (latest !== confirmed) return flush();
      }
      onState(state === "saved" && latest !== confirmed ? "editing" : state);
    };
    send(text, isLeaving).then(
      () => {
        confirmed = text;
        settle("saved");
      },
      () => settle("failed"),
    );
  };
  return {
    edit(text: string) {
      latest = text;
      onState("editing");
    },
    flush,
  };
}
