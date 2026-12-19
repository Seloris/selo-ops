// The cases footer.mjs is held to, data only, for Selo Ops' web to run against its mirror (markdownShapes.ts):
// each message, and what `shapes` returns for it (`body` left out).
export const CASES = [
  {
    name: "a done footer: recap, commit, changelog, next",
    message: "Report.\n\n---\n## ✅ JOB DONE\n> Due dates on todos\n`f677536` feat(due-date): api — optional due date · branch `main` · not pushed\nChangelog: Added — A todo can carry a due date.\nNext: Try it · `/selo-flow:try web`\n",
    done: { recap: "Due dates on todos", commits: [{ sha: "f677536", subject: "feat(due-date): api — optional due date" }], changelog: "Added — A todo can carry a due date.", next: [{ summary: "Try it", prompt: "/selo-flow:try web" }] },
    commit: null,
    status: null,
  },
  {
    name: "a Next line without its prompt keeps the footer",
    message: "## ✅ JOB DONE\n> x\nNext: build it",
    done: { recap: "x", commits: [], changelog: null, next: [{ summary: "build it", prompt: null }] },
    commit: null,
    status: null,
  },
  {
    name: "the summary may hold ` · `: the prompt in backticks ends the line",
    message: "## JOB DONE\n> x\nNext: Build the 2 stages · api, then web · `/selo-flow:pilot .planning/blueprints/nc.md`",
    done: { recap: "x", commits: [], changelog: null, next: [{ summary: "Build the 2 stages · api, then web", prompt: "/selo-flow:pilot .planning/blueprints/nc.md" }] },
    commit: null,
    status: null,
  },
  {
    name: "a line that is no footer line after the heading: no footer",
    message: "## ✅ JOB DONE\n> x\nAnd one more thing?",
    done: null,
    commit: null,
    status: null,
  },
  {
    name: "a heading inside a code block is no footer",
    message: "Example:\n```\n## ✅ JOB DONE\n> x\n```\nStatus: drafting the rules",
    done: null,
    commit: null,
    status: "drafting the rules",
  },
  {
    name: "a commit proposed, scope given",
    message: "Status: web stage ready\n\n```\nfeat(due-date): web — due dates\n\nSpec: pending (x.md)\n```",
    done: null,
    commit: { subject: "feat(due-date): web — due dates", body: "Spec: pending (x.md)" },
    status: "web stage ready",
  },
  {
    name: "a commit proposed without a scope (chore)",
    message: "Commit?\n\n```\nchore: bump the lockfile\n```",
    done: null,
    commit: { subject: "chore: bump the lockfile", body: "" },
    status: null,
  },
  {
    name: "a yaml block is no commit",
    message: "The manifest:\n```yaml\nname: x\n```",
    done: null,
    commit: null,
    status: null,
  },
  {
    name: "a Status line inside a code block is not read",
    message: "Status: real\n```\nStatus: quoted\n```\nDone.",
    done: null,
    commit: null,
    status: "real",
  },
];
