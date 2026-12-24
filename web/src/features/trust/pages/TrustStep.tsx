import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { TrustFailure, useOpenTerminalMutation, useTrustMutation, useTrustStepQuery } from "../data/useTrust.ts";
import { TrustStepDialog } from "../ui/TrustStepDialog.tsx";
import { trustErrorText, type RefusedFolder } from "../ui/trustStep.ts";

interface TrustStepContextValue {
  // Resolves true once the refused launch may be sent again (« Faire confiance » recorded, or « Réessayer »), false on
  // « Annuler ». `isAgain`: it was refused again since the last yes.
  ask(folder: RefusedFolder, isAgain: boolean): Promise<boolean>;
  isAsking: boolean;
}

// app FR-47. Outside the app shell's provider, nothing asks: the refusal stays.
const TrustStepContext = createContext<TrustStepContextValue>({ ask: () => Promise.resolve(false), isAsking: false });

export const useTrustStep = () => useContext(TrustStepContext);

interface Asked {
  key: number;
  folder: RefusedFolder;
  isAgain: boolean;
  answer(isYes: boolean): void;
}

export function TrustStepProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  // A second question while one is open answers the first no, so that no launch waits for good.
  const ask = useCallback(
    (folder: RefusedFolder, isAgain: boolean) =>
      new Promise<boolean>((resolve) =>
        setAsked((before) => {
          before?.answer(false);
          return { key: (before?.key ?? 0) + 1, folder, isAgain, answer: resolve };
        }),
      ),
    [],
  );
  const isAsking = asked !== null;
  const value = useMemo(() => ({ ask, isAsking }), [ask, isAsking]);
  return (
    <TrustStepContext value={value}>
      {children}
      {asked !== null && (
        <Step
          key={asked.key}
          folder={asked.folder}
          isAgain={asked.isAgain}
          onAnswer={(isYes) => {
            asked.answer(isYes);
            // Another question may have taken its place while its trust was being recorded.
            setAsked((current) => (current === asked ? null : current));
          }}
        />
      )}
    </TrustStepContext>
  );
}

const textOf = (error: Error) => trustErrorText(error instanceof TrustFailure ? error.code : null, error.message);

function Step({ folder, isAgain, onAnswer }: { folder: RefusedFolder; isAgain: boolean; onAnswer(isYes: boolean): void }) {
  const step = useTrustStepQuery(folder.id);
  const trust = useTrustMutation();
  const terminal = useOpenTerminalMutation();
  const failure = trust.error ?? terminal.error;
  return (
    <TrustStepDialog
      root={folder.root}
      declared={step.data?.declared ?? null}
      loadError={step.isError ? textOf(step.error) : null}
      isAgain={isAgain}
      isPending={trust.isPending}
      isOpening={terminal.isPending}
      error={failure === null ? null : textOf(failure)}
      terminal={terminal.data === undefined ? null : { isOpened: terminal.data.isOpened, command: step.data?.command ?? null }}
      onTrust={() => {
        terminal.reset();
        trust.mutate(folder.id, { onSuccess: () => onAnswer(true) });
      }}
      onOpenTerminal={() => {
        trust.reset();
        terminal.mutate(folder.id);
      }}
      onCopy={copyText}
      onRetry={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
    />
  );
}
