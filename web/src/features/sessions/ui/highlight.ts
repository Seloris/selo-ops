// sessions-live FR-85: a light colouring of a code block — its keywords, strings and comments, a diff's added and
// removed lines — so that code reads at a glance; no grammar, so a rare construct may stay uncoloured.

export type TokenKind = "keyword" | "string" | "comment" | "added" | "removed";
export interface Token {
  text: string;
  kind: TokenKind | null;
}

const KEYWORDS = new Set(
  (
    "const let var function return if else for while do switch case break continue default import from export class new " +
    "await async true false null undefined type interface extends implements enum def elif in of try catch finally throw " +
    "yield as public private protected static void this self None True False lambda pass with fn pub mut struct impl use " +
    "match where then fi esac"
  ).split(" "),
);
// The languages whose comments start with « # ».
const HASH_COMMENTS = new Set(["sh", "bash", "shell", "zsh", "console", "py", "python", "yaml", "yml", "toml", "rb", "ruby", "ps1", "powershell"]);
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|` + "`(?:\\\\.|[^`\\\\])*`";
const SLASH_COMMENT = String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/`;
const HASH_COMMENT = String.raw`#[^\n]*`;

export function highlight(code: string, language: string | null): Token[] {
  const lang = (language ?? "").toLowerCase();
  // A block with no language may hold prose or a URL: nothing coloured.
  if (lang === "") return code ? [{ text: code, kind: null }] : [];
  if (lang === "diff" || lang === "patch") {
    return code.split("\n").map((line, i, all) => ({
      text: i < all.length - 1 ? `${line}\n` : line,
      kind: line.startsWith("+") && !line.startsWith("+++") ? "added" : line.startsWith("-") && !line.startsWith("---") ? "removed" : null,
    }));
  }
  const pattern = new RegExp(`(${HASH_COMMENTS.has(lang) ? HASH_COMMENT : SLASH_COMMENT})|(${STRING})|([A-Za-z_$][\\w$]*)`, "g");
  const tokens: Token[] = [];
  const plain = (text: string) => {
    if (!text) return;
    const last = tokens[tokens.length - 1];
    if (last && last.kind === null) last.text += text;
    else tokens.push({ text, kind: null });
  };
  let at = 0;
  for (const match of code.matchAll(pattern)) {
    const [text] = match;
    plain(code.slice(at, match.index));
    if (match[1] !== undefined) tokens.push({ text, kind: "comment" });
    else if (match[2] !== undefined) tokens.push({ text, kind: "string" });
    else if (KEYWORDS.has(text)) tokens.push({ text, kind: "keyword" });
    else plain(text);
    at = match.index + text.length;
  }
  plain(code.slice(at));
  return tokens;
}
