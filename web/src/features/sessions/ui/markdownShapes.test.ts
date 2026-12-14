import { describe, expect, it } from "vitest";
import { isArtifactHref, safeHref, splitShapes } from "./markdownShapes.ts";

describe("splitShapes", () => {
  it("leaves plain Markdown as one part", () => {
    expect(splitShapes("## Title\n\n- a\n- b\n")).toEqual([{ kind: "markdown", text: "## Title\n\n- a\n- b" }]);
  });

  it("takes the done footer out, with its recap, commits, changelog and next steps", () => {
    const text = [
      "Built.",
      "",
      "---",
      "## ✅ JOB DONE",
      "> Paiement en une page",
      "`7d02b18` feat(one-step-checkout): web — one page · branch `one-step-checkout` · not merged",
      "Changelog: Added — One page checkout.",
      "Next: Construire l'étape 3 · `/selo-flow:build x.md --stage 3`",
      "Next: Relire",
    ].join("\n");
    expect(splitShapes(text)).toEqual([
      { kind: "markdown", text: "Built." },
      {
        kind: "done",
        recap: "Paiement en une page",
        commits: [{ hash: "7d02b18", subject: "feat(one-step-checkout): web — one page", where: "branch `one-step-checkout` · not merged" }],
        changelog: "Added — One page checkout.",
        next: [
          { summary: "Construire l'étape 3", prompt: "/selo-flow:build x.md --stage 3" },
          { summary: "Relire", prompt: null },
        ],
        review: null,
      },
    ]);
  });

  it("takes the footer's Changelog line as written, its kind in French or in English", () => {
    const footer = (line: string) => splitShapes(`Fait.\n\n---\n## ✅ JOB DONE\n> Récap\n${line}`)[1];
    expect(footer("Changelog: Ajouté — Paiement en une page.")).toMatchObject({ kind: "done", changelog: "Ajouté — Paiement en une page." });
    expect(footer("Changelog: Fixed — One page checkout.")).toMatchObject({ kind: "done", changelog: "Fixed — One page checkout." });
  });

  it("takes a commit message proposed in the closing code block out, and a Status line in place", () => {
    const text = "Le récap est prêt.\n\nStatus: Étape 3 codée, commit à valider.\n\n```\nfeat(x): web — sticky summary\n\nSpec: pending (a.md)\n```\n";
    expect(splitShapes(text)).toEqual([
      { kind: "markdown", text: "Le récap est prêt." },
      { kind: "status", text: "Étape 3 codée, commit à valider." },
      { kind: "commit", message: "feat(x): web — sticky summary\n\nSpec: pending (a.md)" },
    ]);
  });

  it("keeps a closing code block that is no commit, and a Status line inside a code block, as Markdown", () => {
    const text = "Voici :\n\n```ts\nconst a = 1;\nStatus: not a line\n```";
    expect(splitShapes(text)).toEqual([{ kind: "markdown", text }]);
  });
});

describe("splitShapes, a done heading that ends nothing", () => {
  it("keeps a done heading inside a code block, or followed by more text, as Markdown", () => {
    const quoted = "The footer reads:\n\n```\n---\n## ✅ JOB DONE\n> recap\n```\n\nThat is all.";
    expect(splitShapes(quoted)).toEqual([{ kind: "markdown", text: quoted }]);
    const middle = "## ✅ JOB DONE\n\nThen I kept going.";
    expect(splitShapes(middle)).toEqual([{ kind: "markdown", text: middle }]);
  });

  it("keeps the footer whose unknown {Word}: line it ignores, its other lines read", () => {
    const text = "## ✅ JOB DONE\n> x\n`f677536` fix(a): b · branch `main` · not pushed\nFoo: some later line\nChangelog: Fixed — y.";
    expect(splitShapes(text)).toEqual([{ kind: "done", recap: "x", commits: [{ hash: "f677536", subject: "fix(a): b", where: "branch `main` · not pushed" }], changelog: "Fixed — y.", next: [], review: null }]);
  });

  it("reads Changelog: and Next: with no space after the colon", () => {
    const text = "## ✅ JOB DONE\n> x\nChangelog:Fixed — y.\nNext:go on";
    expect(splitShapes(text)).toEqual([{ kind: "done", recap: "x", commits: [], changelog: "Fixed — y.", next: [{ summary: "go on", prompt: null }], review: null }]);
  });

  // selo-feed's footer-cases: the Review line (`session` BR-83).
  it("reads a Review line after the commits, its kind and reason", () => {
    const text = "## ✅ JOB DONE\n> x\n`f677536` feat(a): b · branch `w` · not merged\nReview: functional+code — une migration, 2 choix pris sans toi\nChangelog: Ajouté — y.";
    expect(splitShapes(text)).toEqual([
      { kind: "done", recap: "x", commits: [{ hash: "f677536", subject: "feat(a): b", where: "branch `w` · not merged" }], changelog: "Ajouté — y.", next: [], review: { kind: "functional+code", reason: "une migration, 2 choix pris sans toi" } },
    ]);
  });

  it.each(["none", "functional", "code", "plan"])("reads Review: %s, the footer done", (kind) => {
    expect(splitShapes(`## ✅ JOB DONE\n> x\nReview: ${kind} — r`)).toEqual([{ kind: "done", recap: "x", commits: [], changelog: null, next: [], review: { kind, reason: "r" } }]);
  });

  it("reads a Review line without its reason, or with a hyphen or an en dash for its dash", () => {
    const reviewOf = (line: string) => (splitShapes(`## ✅ JOB DONE\n> x\n${line}`)[0] as { review: unknown }).review;
    expect(reviewOf("Review: none")).toEqual({ kind: "none", reason: null });
    expect(reviewOf("Review: code - une migration")).toEqual({ kind: "code", reason: "une migration" });
    expect(reviewOf("Review: code – une migration")).toEqual({ kind: "code", reason: "une migration" });
  });

  it("ignores a Review line of an unknown kind, the footer kept", () => {
    expect(splitShapes("## ✅ JOB DONE\n> x\nReview: maybe — r")).toEqual([{ kind: "done", recap: "x", commits: [], changelog: null, next: [], review: null }]);
  });

  it("keeps a footer holding a sentence with a colon as Markdown", () => {
    const text = "## ✅ JOB DONE\n> x\nAnd one more thing: why?";
    expect(splitShapes(text)).toEqual([{ kind: "markdown", text }]);
  });

  it("takes a style commit as a commit to approve", () => {
    expect(splitShapes("Ready:\n\n```\nstyle(app): tidy the header\n```")).toEqual([
      { kind: "markdown", text: "Ready:" },
      { kind: "commit", message: "style(app): tidy the header" },
    ]);
  });
});

describe("splitShapes, a commit block before the done footer", () => {
  it("keeps the closing commit block of a message that ends with a done footer as an ordinary code block", () => {
    const text = [
      "Squashed.",
      "",
      "```",
      "feat(session): a landing shown under its developing session",
      "",
      "Spec: session ~BR-24",
      "```",
      "",
      "---",
      "## ✅ JOB DONE",
      "> Le merge s'affiche sous la session qui a développé le travail.",
      "`d558f72` feat(session): a landing shown under its developing session · branch `w` · not merged",
    ].join("\n");
    const shapes = splitShapes(text);
    expect(shapes.map((s) => s.kind)).toEqual(["markdown", "done"]);
    expect(shapes[0]).toEqual({
      kind: "markdown",
      text: "Squashed.\n\n```\nfeat(session): a landing shown under its developing session\n\nSpec: session ~BR-24\n```",
    });
  });

  it("keeps the amber commit block of a message that ends with it and has no footer", () => {
    expect(splitShapes("Commit ?\n\n```\nfix(session): x\n```").map((s) => s.kind)).toEqual(["markdown", "commit"]);
  });
});

describe("safeHref", () => {
  it("lets web and mail addresses through", () => {
    expect(safeHref("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
  });

  it("refuses any other scheme or path", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("file:///etc/passwd")).toBeNull();
    expect(safeHref("../blueprints/a.md")).toBeNull();
  });
});

describe("isArtifactHref", () => {
  it("takes a claude.ai artifact's address, of chat or of code", () => {
    expect(isArtifactHref("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN")).toBe(true);
    expect(isArtifactHref("https://claude.ai/code/artifact/0f1e2d3c-aaaa-bbbb-cccc-123456789abc")).toBe(true);
    expect(isArtifactHref("https://claude.ai/public/artifacts/0f1e2d3c-aaaa-bbbb-cccc-123456789abc")).toBe(true);
  });

  it("takes the address with its query or its anchor, as claude.ai shares it", () => {
    expect(isArtifactHref("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN?org=0f1e2d3c-aaaa-bbbb-cccc-123456789abc")).toBe(true);
    expect(isArtifactHref("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN#section")).toBe(true);
  });

  it("leaves any other link as it is", () => {
    expect(isArtifactHref("https://claude.ai/chat/abc")).toBe(false);
    expect(isArtifactHref("http://claude.ai/artifact/abc")).toBe(false);
    expect(isArtifactHref("https://claude.ai.evil.com/artifact/abc")).toBe(false);
    expect(isArtifactHref("mailto:a@b.c")).toBe(false);
    expect(isArtifactHref("https://www.claude.ai/artifact/abc")).toBe(false);
    expect(isArtifactHref("https://claude.ai:8443/artifact/abc")).toBe(false);
    expect(isArtifactHref("https://user@claude.ai/artifact/abc")).toBe(false);
    expect(isArtifactHref("https://:pw@claude.ai/artifact/abc")).toBe(false);
    expect(isArtifactHref("https://claude.ai/artifact/abc/../../api")).toBe(false);
    expect(isArtifactHref("https://claude.site/artifacts/abc")).toBe(false);
  });
});
