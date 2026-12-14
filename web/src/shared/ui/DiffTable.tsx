import { Fragment, type ReactNode } from "react";
import { isCode, type CodeRow, type DiffRow } from "../lib/diffRows.ts";
import styles from "./DiffTable.module.css";

const SIGN = { add: "+", remove: "−", context: " " } as const;

// What a changed line takes when `line` is given: its sign a button (`label` words it, `onPick` acts), and `below`, shown
// under the line when not null (sessions-live FR-188's comments).
export interface DiffLineSlot {
  label: (row: CodeRow) => string;
  onPick: (row: CodeRow) => void;
  below: (row: CodeRow) => ReactNode;
}

// A unified diff's rows, each line numbered in the file before and after, added lines green, removed lines red, hunk headers
// tinted (sessions-live FR-51, workbench FR-28); `gapLabel` words the unchanged lines folded between two hunks.
export function DiffTable({ rows, gapLabel, line }: { rows: DiffRow[]; gapLabel: (count: number) => string; line?: DiffLineSlot }) {
  return (
    <table className={styles.table}>
      <tbody>
        {rows.map((row, i) => {
          if (!isCode(row)) return <FullRow key={i} row={row} gapLabel={gapLabel} />;
          const isChanged = line !== undefined && row.kind !== "context";
          const below = isChanged ? line.below(row) : null;
          return (
            <Fragment key={i}>
              <tr className={styles[row.kind]}>
                <td className={styles.ln}>{row.old ?? ""}</td>
                <td className={styles.ln}>{row.new ?? ""}</td>
                <td className={styles.sign}>
                  {isChanged ? (
                    <button type="button" className={styles.pick} aria-label={line.label(row)} title={line.label(row)} onClick={() => line.onPick(row)}>
                      {SIGN[row.kind]}
                    </button>
                  ) : (
                    SIGN[row.kind]
                  )}
                </td>
                <td className={styles.text}>{row.text || " "}</td>
              </tr>
              {below !== null && below !== undefined && (
                <tr className={styles.below}>
                  <td colSpan={4}>{below}</td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function FullRow({ row, gapLabel }: { row: Exclude<DiffRow, CodeRow>; gapLabel: (count: number) => string }) {
  if (row.kind === "gap")
    return (
      <tr className={styles.gap}>
        <td className={styles.ln}>⋯</td>
        <td className={styles.ln}>⋯</td>
        <td colSpan={2}>{gapLabel(row.count)}</td>
      </tr>
    );
  return (
    <tr className={styles[row.kind]}>
      <td colSpan={4} className={styles.text}>
        {row.text}
      </td>
    </tr>
  );
}
