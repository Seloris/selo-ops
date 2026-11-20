import { isCode, type CodeRow, type DiffRow } from "../lib/diffRows.ts";
import styles from "./DiffTable.module.css";

const SIGN = { add: "+", remove: "−", context: " " } as const;

// A unified diff's rows, each line numbered in the file before and after, added lines green, removed lines red, hunk headers
// tinted (sessions-live FR-51, workbench FR-28); `gapLabel` words the unchanged lines folded between two hunks.
export function DiffTable({ rows, gapLabel }: { rows: DiffRow[]; gapLabel: (count: number) => string }) {
  return (
    <table className={styles.table}>
      <tbody>
        {rows.map((row, i) =>
          isCode(row) ? (
            <tr key={i} className={styles[row.kind]}>
              <td className={styles.ln}>{row.old ?? ""}</td>
              <td className={styles.ln}>{row.new ?? ""}</td>
              <td className={styles.sign}>{SIGN[row.kind]}</td>
              <td className={styles.text}>{row.text || " "}</td>
            </tr>
          ) : (
            <FullRow key={i} row={row} gapLabel={gapLabel} />
          ),
        )}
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
