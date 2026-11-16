// sessions-live FR-69: « Texte collé (N lignes) », a last empty line not counted.
export const pasteLineCount = (text: string) => text.replace(/\n+$/, "").split("\n").length;
