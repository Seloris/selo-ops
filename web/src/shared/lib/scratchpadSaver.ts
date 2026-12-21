// `life-project` FR-02, `sessions-live` FR-234: what a « Bloc-notes » reads; `idle` and `editing` read nothing.
export type ScratchpadState = "idle" | "editing" | "saving" | "saved" | "failed";

// A « Bloc-notes »' saves, one at a time, always of the field's latest text, so that an older text never lands after a
// newer one. Leaving the page sends at once, whatever is in flight: the page will not wait. It outlives its field: `text`
// and `state` give what a field shown again on it starts from, `listen` who hears its state from now on.
export function createScratchpadSaver(saved: string, send: (text: string, isLeaving: boolean) => Promise<unknown>) {
  let latest = saved;
  // Null after a failure: the server may hold the text refused or not, so that the next flush always sends.
  let confirmed: string | null = saved;
  let isSending = false;
  let isQueued = false;
  let current: ScratchpadState = "idle";
  let listener: (state: ScratchpadState) => void = () => undefined;
  const report = (state: ScratchpadState) => {
    current = state;
    listener(state);
  };
  const flush = (isLeaving = false): void => {
    if (isSending && !isLeaving) {
      isQueued = true;
      return;
    }
    // A text put back as it was saved still goes when another one is on its way.
    if (latest === confirmed && !isSending) return;
    const text = latest;
    isSending = true;
    report("saving");
    const settle = (state: ScratchpadState) => {
      isSending = false;
      if (isQueued) {
        isQueued = false;
        if (latest !== confirmed) return flush();
      }
      report(state === "saved" && latest !== confirmed ? "editing" : state);
    };
    send(text, isLeaving).then(
      () => {
        confirmed = text;
        settle("saved");
      },
      () => {
        confirmed = null;
        settle("failed");
      },
    );
  };
  return {
    edit(text: string) {
      latest = text;
      report("editing");
    },
    flush,
    text: () => latest,
    state: () => current,
    isSaved: () => !isSending && latest === confirmed,
    listen(next: (state: ScratchpadState) => void) {
      listener = next;
    },
  };
}

export type ScratchpadSaver = ReturnType<typeof createScratchpadSaver>;
