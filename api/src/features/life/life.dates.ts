// `life` BR-02, BR-03: days and moments on the machine's local time; a day is `YYYY-MM-DD`, a time `HH:MM`.

const pad = (n: number) => String(n).padStart(2, "0");

export const localDayOf = (at: Date): string => `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

const partsOf = (day: string): [number, number, number] => {
  const [y, m, d] = day.split("-").map(Number);
  return [y ?? 0, m ?? 1, d ?? 1];
};

// The local moment of a day at a time.
export function momentOf(day: string, time: string): Date {
  const [y, m, d] = partsOf(day);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h ?? 0, min ?? 0);
}

const daysInMonth = (y: number, m: number) => new Date(y, m, 0).getDate();

function addDays(day: string, n: number): string {
  const [y, m, d] = partsOf(day);
  return localDayOf(new Date(y, m - 1, d + n));
}

// A monthly one on its anchor day, or the month's last day when the month is shorter.
function addMonth(day: string, anchorDay: number): string {
  const [y, m] = partsOf(day);
  const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
  return `${String(ny)}-${pad(nm)}-${pad(Math.min(anchorDay, daysInMonth(ny, nm)))}`;
}

export type Repeat = "none" | "daily" | "weekly" | "monthly";

// `life` BR-02: a repeated to-do checked moves to its next occurrence after its due date that is after today too, so
// that checking one early still moves it on.
export function nextOccurrence(due: string, repeat: Exclude<Repeat, "none">, today: string, anchorDay: number): string {
  const step = (day: string) => (repeat === "daily" ? addDays(day, 1) : repeat === "weekly" ? addDays(day, 7) : addMonth(day, anchorDay));
  let next = step(due);
  while (next <= today) next = step(next);
  return next;
}

export const dayOfMonth = (day: string): number => partsOf(day)[2];

// `life` BR-02: late before today, due today on it; a checked one is neither.
export function dueStateOf(due: string | null, doneOn: string | null, today: string): "late" | "today" | null {
  if (due === null || doneOn !== null) return null;
  if (due < today) return "late";
  return due === today ? "today" : null;
}
