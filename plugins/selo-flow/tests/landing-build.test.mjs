// The build check of a landing (Selo Ops #323): what `land` would leave on the base branch compiles, or stays out of it.
import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "landing.mjs");
const identity = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

// A compiler's stand-in: each name of uses.txt must be in imports.txt; it writes dist/ and counts its runs.
const BUILD = `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const names = (f) => readFileSync(f, "utf8").split(/\\r?\\n/).filter((l) => l && l !== "--");
appendFileSync(process.env.BUILD_LOG, process.cwd().replace(/\\\\/g, "/") + "\\n");
const missing = names("uses.txt").filter((n) => !names("imports.txt").includes(n));
for (const n of missing) console.log("src/Bits.tsx(1,1): error TS2304: Cannot find name '" + n + "'.");
if (missing.length) process.exit(2);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/out.txt", "built");
`;
// Lines far enough apart for two edits never to conflict in git.
const spaced = (...names) => names.join("\n--\n--\n--\n--\n") + "\n";

const withProject = (fn, { api = "node build.mjs", web = "node build.mjs", prepare = null } = {}) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-build-")));
  const main = join(dir, "main");
  const log = join(dir, "builds.log");
  const env = { ...process.env, ...identity, SELO_CLAUDE_HOME: join(dir, "home"), BUILD_LOG: log };
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8", env });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}${r.stdout}`);
    return r.stdout.trim();
  };
  const put = (at, path, content) => {
    mkdirSync(dirname(join(at, path)), { recursive: true });
    writeFileSync(join(at, path), content);
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: main, encoding: "utf8", env });
    return { ...r, json: r.stdout.trim() ? JSON.parse(r.stdout) : null };
  };
  const t = {
    dir, main, env, git, put, run,
    // A worktree with one commit of work, registered.
    work: (name, files) => {
      const wt = join(dir, name);
      git(main, "worktree", "add", "-q", wt, "-b", name);
      for (const [path, content] of Object.entries(files)) put(wt, path, content);
      git(wt, "add", ".");
      git(wt, "commit", "-q", "-m", `feat(${name}): work`, "-m", "Spec: none (test)");
      const added = run("add", wt, "--base", "main");
      assert.equal(added.status, 0, added.stderr);
      return wt;
    },
    commit: (at, path, content) => {
      put(at, path, content);
      git(at, "add", ".");
      git(at, "commit", "-q", "-m", `chore: ${path}`);
    },
    head: () => git(main, "rev-parse", "HEAD"),
    subjects: () => git(main, "log", "--format=%s", "-10").split("\n"),
    entry: (name) => run("list").json.find((e) => e.worktree === name),
    builds: () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => l.slice(dir.length + 1)) : []),
  };
  try {
    mkdirSync(join(dir, "home", "sessions"), { recursive: true });
    mkdirSync(main);
    git(main, "init", "-q", "-b", "main");
    put(main, "selo.yaml", "name: x\ncomponents:\n  - {name: api, path: api, handoff: api/contract.txt}\n  - {name: web, path: web, needs: [api]}\n  - {name: desk, path: desk, needs: [web]}\n");
    const block = (build) => `\`\`\`component\nkind: lib\ncommands:\n${build ? `  build: ${build}\n` : ""}  test: node -e 0\n`;
    put(main, "api/CLAUDE.md", block(api) + "```\n");
    put(main, "web/CLAUDE.md", `${block(web)}${prepare ? `  prepare: ${prepare}\n` : ""}\`\`\`\n`);
    put(main, "desk/CLAUDE.md", block("node build.mjs") + "```\n");
    for (const c of ["api", "web", "desk"]) {
      put(main, `${c}/build.mjs`, BUILD);
      put(main, `${c}/imports.txt`, spaced("A", "Hourglass"));
      put(main, `${c}/uses.txt`, "A\n");
    }
    put(main, "api/contract.txt", "v1\n");
    put(main, ".gitignore", "dist/\nnode_modules/\n");
    put(main, "web/dist/out.txt", "served");
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "init");
    return fn(t);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
};
const DROPS = { "web/imports.txt": "A\n" }; // the import nothing uses any more
const USES = { "web/uses.txt": spaced("A", "Hourglass") }; // the other work uses it

test("a train whose works compile apart and not together: the second never reaches the base branch", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    const wt = t.work("uses", USES);
    const out = t.run("land", "drops", "uses", "--yes");
    assert.deepEqual(t.subjects(), ["feat(drops): work", "init"], "the base branch keeps what compiles");
    assert.equal(out.status, 8, out.stderr);
    assert.deepEqual(out.json.map((r) => r.action), ["landed", "failed"]);
    assert.equal(out.json[1].compile.component, "web");
    assert.match(out.json[1].compile.output, /TS2304: Cannot find name 'Hourglass'/);
    assert.equal(t.entry("uses").status, "failed");
    assert.match(t.entry("uses").reason, /^web does not compile on main [0-9a-f]{7}: src\/Bits\.tsx\(1,1\): error TS2304: Cannot find name 'Hourglass'\.$/);
    assert.equal(readFileSync(join(t.main, "web/dist/out.txt"), "utf8"), "served", "the served build is never written");
    assert.equal(t.git(t.main, "status", "--porcelain"), "");
    assert.ok(t.builds().every((b) => b === "uses/web"), "built in the work's worktree");

    // Fixed as a conflict is: in the worktree, `git add`, resync, land.
    t.put(wt, "web/imports.txt", spaced("A", "Hourglass"));
    const unstaged = t.run("resync", "uses");
    assert.equal(unstaged.status, 5, "a fix not added is never swept in");
    t.git(wt, "add", "web/imports.txt");
    const again = t.run("resync", "uses");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(t.git(wt, "rev-list", "--count", "main..HEAD"), "1", "one commit still");
    const landed = t.run("land", "uses", "--yes");
    assert.equal(landed.status, 0, landed.stderr);
    assert.deepEqual(landed.json[0].build, ["web"]);
    assert.deepEqual(t.subjects().slice(0, 2), ["feat(uses): work", "feat(drops): work"]);
    assert.ok(!existsSync(wt));
  }));

test("a build that fails: the train goes on with the works that do not hold the failed one", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    const uses = t.work("uses", USES);
    const holds = join(t.dir, "holds");
    t.git(t.main, "worktree", "add", "-q", holds, "-b", "holds", "uses");
    t.commit(holds, "note.txt", "n\n");
    assert.equal(t.run("add", holds, "--base", "main").status, 0);
    t.work("other", { "other.txt": "o\n" });
    const out = t.run("land", "drops", "uses", "holds", "other", "--yes");
    assert.equal(out.status, 8, out.stderr);
    assert.deepEqual(out.json.map((r) => r.action), ["landed", "failed", "skipped", "landed"]);
    assert.match(out.json[2].reason, /holds uses/);
    assert.match(out.stderr, /uses: web does not compile/);
    assert.equal(t.entry("holds").status, "ready");
    assert.equal(t.subjects()[0], "feat(other): work");
    assert.ok(existsSync(uses));
  }));

test("a fix added, then a base that moved into a conflict: the fix is kept, resync concludes", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    const wt = t.work("uses", USES);
    assert.equal(t.run("land", "drops", "uses", "--yes").status, 8);
    t.commit(t.main, "web/uses.txt", spaced("A", "B"));
    t.put(wt, "web/imports.txt", spaced("A", "B", "Hourglass"));
    t.git(wt, "add", "web/imports.txt");
    assert.equal(t.run("resync", "uses").status, 3);
    t.put(wt, "web/uses.txt", spaced("A", "B", "Hourglass"));
    t.git(wt, "add", "web/uses.txt");
    const again = t.run("resync", "uses");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(t.run("land", "uses", "--yes").status, 0);
    assert.equal(t.git(t.main, "show", "HEAD:web/imports.txt"), spaced("A", "B", "Hourglass").trim());
  }));

test("a base branch that did not move since the worktree's check builds nothing; one that moved, once", () =>
  withProject((t) => {
    const same = t.work("same", USES);
    const sha = t.entry("same").sha;
    const out = t.run("land", "same", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(out.json[0].build, []);
    assert.equal(out.json[0].sha, sha, "its commit as registered");
    assert.deepEqual(t.builds(), []);
    assert.ok(!existsSync(same));
    // Registered on an old base, resynced by hand: that merge compiled nothing, the landing does.
    t.work("late", { "web/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    assert.equal(t.run("resync", "late").status, 0);
    assert.equal(t.run("land", "late", "--yes").status, 0);
    assert.deepEqual(t.builds(), ["late/web"]);
  }));

test("the dry run names what it would build, and the components without a build command", () =>
  withProject((t) => {
    t.work("one", { "a.txt": "a\n" });
    t.work("two", { "web/new.txt": "n\n", "api/new.txt": "n\n" });
    const out = t.run("land", "one", "two");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual([out.json[0].build, out.json[0].noBuild], [[], []]);
    assert.deepEqual([out.json[1].build, out.json[1].noBuild], [["web"], ["api"]]);
    assert.deepEqual(t.builds(), []);
    assert.equal(t.entry("two").status, "ready");
    const landed = t.run("land", "one", "two", "--yes");
    assert.equal(landed.status, 0, landed.stderr);
    assert.deepEqual(landed.json[1].noBuild, ["api"], "said, not refused");
  }, { api: null }));

test("a component that consumes the contract of a touched one is built too, not those further on", () =>
  withProject((t) => {
    t.work("contract", { "api/contract.txt": "v2\n" });
    t.commit(t.main, "a.txt", "a\n");
    assert.equal(t.run("land", "contract", "--yes").status, 0);
    assert.deepEqual(t.builds(), ["contract/api", "contract/web"]);
  }));

test("a worktree freed or gone is made again for the check, then removed", () =>
  withProject((t) => {
    const wt = t.work("gone", { "web/new.txt": "n\n" });
    t.git(t.main, "worktree", "remove", wt);
    t.commit(t.main, "a.txt", "a\n");
    const out = t.run("land", "gone", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(t.builds(), ["gone/web"]);
    assert.ok(!existsSync(wt));
  }));

test("a file not committed in the worktree stops the check, exit 5: the build would not be the landing's", () =>
  withProject((t) => {
    const wt = t.work("dirty", { "web/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    t.put(wt, "web/forgotten.txt", "f\n");
    const before = t.head();
    const out = t.run("land", "dirty", "--yes");
    assert.equal(out.status, 5, out.stderr);
    assert.match(out.json[0].reason, /web\/forgotten\.txt/);
    assert.equal(t.head(), before);
    assert.deepEqual(t.builds(), []);
  }));

test("the prepare command runs before the build; a tracked file it rewrites is put back", () =>
  withProject((t) => {
    t.work("prep", { "web/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    const out = t.run("land", "prep", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.json[0].worktreeRemoval, "removed: worktree and branch");
    assert.ok(t.builds().includes("prep/web"));
  }, { prepare: `node -e "require('fs').writeFileSync('uses.txt','Nope')"` }));

// A fake npm first on the PATH: it records where it ran, and what npm writes when it succeeds.
const withNpm = (t) => {
  const bin = join(t.dir, "bin");
  const npmLog = join(t.dir, "npm.log");
  t.put(bin, "npm.cjs", `const fs = require("fs");
fs.appendFileSync(${JSON.stringify(npmLog)}, process.cwd().slice(${t.dir.length + 1}).replace(/\\\\/g, "/") + ": " + process.argv.slice(2).join(" ") + "\\n");
if (process.env.NPM_EXIT === "1") process.exit(1);
fs.mkdirSync("node_modules", { recursive: true });
fs.writeFileSync("node_modules/.package-lock.json", "{}");
`);
  t.put(bin, "npm.cmd", `@node "%~dp0npm.cjs" %*\r\n`);
  writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec node "$(dirname "$0")/npm.cjs" "$@"\n`, { mode: 0o755 });
  const key = Object.keys(t.env).find((k) => k.toUpperCase() === "PATH");
  t.env[key] = bin + delimiter + t.env[key];
  return () => (existsSync(npmLog) ? readFileSync(npmLog, "utf8").split("\n").filter(Boolean) : []);
};
// At the repository's top, above every component, as an Nx workspace holds one for its apps.
const LOCK = "package-lock.json";

test("packages: installed when missing or older than the lockfile, never through a linked node_modules", () =>
  withProject((t) => {
    const installs = withNpm(t);
    t.commit(t.main, "web/package-lock.json", "{}\n");

    t.work("first", { "web/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    t.env.NPM_EXIT = "1";
    const failed = t.run("land", "first", "--yes");
    assert.equal(failed.status, 8, failed.stderr);
    assert.match(failed.json[0].reason, /npm install --no-save in web\)/);
    t.env.NPM_EXIT = "0";
    assert.equal(t.run("land", "first", "--yes").status, 0);
    assert.deepEqual(installs(), ["first/web: install --no-save", "first/web: install --no-save"]);

    const linked = t.work("linked", { "web/newer.txt": "n\n" });
    t.put(t.dir, "shared/dep/index.js", "dep");
    symlinkSync(join(t.dir, "shared"), join(linked, "web", "node_modules"), "junction");
    t.commit(t.main, "b.txt", "b\n");
    const out = t.run("land", "linked", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.equal(installs().length, 2);
    assert.equal(out.json[0].worktreeRemoval, "removed: worktree and branch");
    assert.equal(readFileSync(join(t.dir, "shared/dep/index.js"), "utf8"), "dep", "the worktree removed, not what it links to");
  }));

test("packages: a lockfile above the components installs there, once for all of them", () =>
  withProject((t) => {
    const installs = withNpm(t);
    t.commit(t.main, LOCK, "{}\n");
    t.work("both", { "web/new.txt": "n\n", "desk/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    const out = t.run("land", "both", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(t.builds(), ["both/web", "both/desk"]);
    assert.deepEqual(installs(), ["both: install --no-save"]);
  }));

test("packages: a worktree made again takes the base checkout's, no install; its build and its removal leave them whole", () =>
  withProject((t) => {
    const installs = withNpm(t);
    // The build reads a package and writes in node_modules, as the tools' caches do.
    t.commit(t.main, "web/use.mjs", `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
if (readFileSync("../node_modules/dep/index.js", "utf8") !== "dep") process.exit(3);
writeFileSync("../node_modules/dep/index.js", "rewritten");
appendFileSync("../node_modules/@x/lib/index.js", " built");
`);
    t.commit(t.main, "lib/index.js", "main");
    t.commit(t.main, LOCK, "{}\n");
    t.put(t.main, "node_modules/dep/index.js", "dep");
    mkdirSync(join(t.main, "node_modules/@x"));
    symlinkSync(join(t.main, "lib"), join(t.main, "node_modules/@x/lib"), "junction");
    t.put(t.main, "node_modules/.package-lock.json", "{}");

    const wt = t.work("again", { "web/new.txt": "n\n" });
    assert.equal(t.run("free", "again").status, 0);
    assert.ok(!existsSync(wt));
    t.commit(t.main, "a.txt", "a\n");
    const out = t.run("land", "again", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(installs(), []);
    assert.equal(out.json[0].worktreeRemoval, "removed: worktree and branch");
    assert.ok(!existsSync(wt), "a workspace's link, its target gone first, leaves no folder behind");
    assert.equal(readFileSync(join(t.main, "node_modules/dep/index.js"), "utf8"), "dep");
    assert.equal(readFileSync(join(t.main, "lib/index.js"), "utf8"), "main");
    assert.equal(t.git(t.main, "status", "--porcelain"), "");

    // A work that changes the dependencies installs its own.
    t.work("deps", { "web/newer.txt": "n\n", [LOCK]: "{ }\n" });
    t.commit(t.main, "b.txt", "b\n");
    t.env.NPM_EXIT = "1";
    assert.equal(t.run("land", "deps", "--yes").status, 8);
    assert.deepEqual(installs(), ["deps: install --no-save"]);
  }, { web: "node build.mjs && node use.mjs" }));

// npm itself, offline: what an install would have generated in the worktree is there, from the worktree's own files.
test("packages: the project's own install scripts run after the copy; one that fails is named, and run again by the next landing", () =>
  withProject((t) => {
    t.env.npm_config_offline = "true";
    t.env.npm_config_update_notifier = "false";
    t.commit(t.main, ".gitignore", "dist/\nnode_modules/\ngen.txt\n");
    t.commit(t.main, "gen.js", `const fs = require("fs");
const from = fs.readFileSync("schema.txt", "utf8");
if (from === "bad") { console.log("error: schema.txt is bad"); process.exit(3); }
fs.writeFileSync("gen.txt", from);
`);
    t.commit(t.main, "schema.txt", "main");
    t.commit(t.main, "lib/schema.txt", "main lib");
    t.commit(t.main, "lib/package.json", JSON.stringify({ name: "@x/lib", version: "1.0.0", scripts: { postinstall: "node ../gen.js" } }));
    t.commit(t.main, "package.json", JSON.stringify({ name: "root", version: "1.0.0", private: true, workspaces: ["lib"], scripts: { prepare: "node gen.js" } }));
    t.commit(t.main, "web/use.mjs", `import { appendFileSync, readFileSync } from "node:fs";
appendFileSync(process.env.BUILD_LOG + ".gen", readFileSync("../gen.txt", "utf8") + "," + readFileSync("../lib/gen.txt", "utf8"));
`);
    const installed = spawnSync("npm install", { cwd: t.main, encoding: "utf8", env: t.env, shell: true });
    assert.equal(installed.status, 0, installed.stderr);
    t.git(t.main, "add", ".");
    t.git(t.main, "commit", "-q", "-m", "chore: lockfile");
    assert.equal(readFileSync(join(t.main, "lib/gen.txt"), "utf8"), "main lib");

    const wt = t.work("gen", { "web/new.txt": "n\n", "schema.txt": "bad", "lib/schema.txt": "work lib" });
    t.commit(t.main, "a.txt", "a\n");
    const failed = t.run("land", "gen", "--yes");
    assert.equal(failed.status, 8, failed.stderr);
    assert.match(failed.json[0].reason, /^web does not install \(npm run prepare in \.\) on main [0-9a-f]{7}: error: schema\.txt is bad/);
    assert.deepEqual(t.builds(), []);

    t.put(wt, "schema.txt", "work");
    t.git(wt, "add", ".");
    assert.equal(t.run("resync", "gen").status, 0);
    const out = t.run("land", "gen", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.equal(readFileSync(join(t.dir, "builds.log.gen"), "utf8"), "work,work lib");
    assert.equal(readFileSync(join(t.main, "gen.txt"), "utf8"), "main", "the base checkout's stay");
    assert.equal(readFileSync(join(t.main, "lib/gen.txt"), "utf8"), "main lib");
  }, { web: "node build.mjs && node use.mjs" }));

test("packages: a worktree whose own are up to date builds with them", () =>
  withProject((t) => {
    const installs = withNpm(t);
    t.commit(t.main, LOCK, "{}\n");
    t.put(t.main, "node_modules/.package-lock.json", "{}");
    t.put(t.main, "node_modules/dep/index.js", "base");
    const wt = t.work("own", { "web/new.txt": "n\n" });
    t.put(wt, "node_modules/dep/index.js", "own");
    t.put(wt, "node_modules/.package-lock.json", "{}");
    t.commit(t.main, "a.txt", "a\n");
    assert.equal(t.run("land", "own", "--yes").status, 8);
    assert.deepEqual(installs(), []);
    assert.equal(readFileSync(join(wt, "node_modules/dep/index.js"), "utf8"), "own");
  }, { web: 'node -e "process.exit(2)"' }));

test("finish: the merge of the base branch makes the builds due too, a contract's consumers included", () =>
  withProject((t) => {
    const wt = t.work("fin", { "api/new.txt": "n\n" });
    t.commit(t.main, "web/new.txt", "n\n");
    const first = t.run("finish", wt);
    assert.equal(first.status, 7, first.stderr);
    assert.deepEqual(first.json.suites, [{ component: "web", path: "web", build: "node build.mjs" }]);
    t.commit(t.main, "api/other.txt", "n\n");
    assert.deepEqual(t.run("finish", wt).json.suites, [
      { component: "api", path: "api", test: "node -e 0", build: "node build.mjs" },
      { component: "web", path: "web", build: "node build.mjs" },
    ]);
  }));

test("a failed work registered again as it is, or on a new commit, is built again: never landed unbuilt", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    const wt = t.work("uses", USES);
    assert.equal(t.run("land", "drops", "uses", "--yes").status, 8);
    const before = t.head();
    const { workSha } = t.entry("uses");
    assert.equal(t.run("add", wt, "--base", "main").status, 0);
    assert.deepEqual([t.entry("uses").status, t.entry("uses").workSha], ["ready", workSha]);
    assert.equal(t.run("land", "uses", "--yes").status, 8);
    t.git(wt, "commit", "-q", "--amend", "-m", "feat(uses): work, again");
    assert.equal(t.run("add", wt, "--base", "main").status, 0);
    assert.equal(t.run("land", "uses", "--yes").status, 8);
    assert.equal(t.head(), before);
  }));

test("a work resynced by hand, then registered again as it is, is still built", () =>
  withProject((t) => {
    const wt = t.work("uses", USES);
    t.commit(t.main, "web/imports.txt", "A\n");
    assert.equal(t.run("resync", "uses").status, 0);
    assert.equal(t.run("add", wt, "--base", "main").status, 0);
    assert.equal(t.run("land", "uses", "--yes").status, 8);
  }));

test("a second run of the same train: the work that holds the failed one is still skipped", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    t.work("bad", USES);
    const holds = join(t.dir, "holds");
    t.git(t.main, "worktree", "add", "-q", holds, "-b", "holds", "bad");
    t.commit(holds, "note.txt", "n\n");
    assert.equal(t.run("add", holds, "--base", "main").status, 0);
    assert.equal(t.run("land", "drops", "bad", "holds", "--yes").status, 8);
    const again = t.run("land", "bad", "holds", "--yes");
    assert.deepEqual(again.json.map((r) => r.action), ["failed", "skipped"], again.stderr);
    assert.equal(t.subjects()[0], "feat(drops): work");
  }));

test("a worktree whose folder is gone, still locked by an ended Claude session, is made again; a lock of the person's is said", () =>
  withProject((t) => {
    const ended = spawnSync(process.execPath, ["-e", "0"]).pid;
    const wt = t.work("gone", { "web/new.txt": "n\n" });
    t.git(t.main, "worktree", "lock", "--reason", `claude session x (pid ${ended})`, wt);
    rmSync(wt, { recursive: true, force: true });
    t.commit(t.main, "a.txt", "a\n");
    const out = t.run("land", "gone", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(t.builds(), ["gone/web"]);
    const kept = t.work("kept", { "web/newer.txt": "n\n" });
    t.git(t.main, "worktree", "lock", "--reason", "mine", kept);
    rmSync(kept, { recursive: true, force: true });
    t.commit(t.main, "b.txt", "b\n");
    const refused = t.run("land", "kept", "--yes");
    assert.equal(refused.status, 1);
    assert.match(refused.json[0].reason, /locked/);
  }));

test("a freed worktree's leftover folder: made again, but never over a file git does not know", () =>
  withProject((t) => {
    const wt = t.work("left", { "web/new.txt": "n\n" });
    assert.equal(t.run("free", "left").status, 0);
    t.put(wt, "web/new.txt", "n\n");
    t.put(wt, "web/mine.txt", "mine\n");
    t.put(wt, "web/dist/out.txt", "ignored\n");
    t.commit(t.main, "a.txt", "a\n");
    const refused = t.run("land", "left", "--yes");
    assert.equal(refused.status, 5, refused.stderr);
    assert.match(refused.json[0].reason, /in .*left: web\/mine\.txt$/);
    assert.ok(existsSync(join(wt, "web/mine.txt")));
    rmSync(join(wt, "web/mine.txt"));
    const out = t.run("land", "left", "--yes");
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(t.builds(), ["left/web"]);
    assert.ok(!existsSync(wt));
  }));

test("a fix added beside a new file outside the components is folded; one inside, or a tracked edit, is named, never the fix", () =>
  withProject((t) => {
    t.work("drops", DROPS);
    const wt = t.work("uses", USES);
    assert.equal(t.run("land", "drops", "uses", "--yes").status, 8);
    t.put(wt, "web/imports.txt", spaced("A", "Hourglass"));
    t.git(wt, "add", "web/imports.txt");
    t.put(wt, "scratch.txt", "s\n");
    t.put(wt, "web/forgotten.txt", "f\n");
    t.put(wt, "api/imports.txt", "A\n");
    const refused = t.run("resync", "uses");
    assert.equal(refused.status, 5);
    assert.match(refused.stderr, /: api\/imports\.txt, web\/forgotten\.txt\s*$/);
    t.git(wt, "restore", "api/imports.txt");
    rmSync(join(wt, "web/forgotten.txt"));
    const out = t.run("resync", "uses");
    assert.equal(out.status, 0, out.stderr);
    assert.ok(existsSync(join(wt, "scratch.txt")));
    const landed = t.run("land", "uses", "--yes");
    assert.equal(landed.status, 0, landed.stderr);
    assert.equal(t.git(t.main, "show", "HEAD:web/imports.txt"), spaced("A", "Hourglass").trim());
  }));

test("a failed build that rewrote a tracked file leaves it as committed: the next try builds again", () =>
  withProject((t) => {
    const wt = t.work("dirt", { "web/new.txt": "n\n" });
    t.commit(t.main, "a.txt", "a\n");
    for (const _ of [1, 2]) assert.equal(t.run("land", "dirt", "--yes").status, 8);
    assert.equal(t.git(wt, "status", "--porcelain"), "");
  }, { web: `node -e "require('fs').writeFileSync('uses.txt','x'),process.exit(2)"` }));

test("a base branch that moves during the build: built again on it, landed or not as that build says", () => {
  for (const [name, moved, status] of [["web/imports.txt", "A\n", 8], ["b.txt", "b\n", 0]])
    withProject((t) => {
      // The first build commits on the base branch, as another landing would.
      t.commit(t.main, "web/move.mjs", `import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
if (!existsSync(process.env.MOVED)) {
  writeFileSync(process.env.MOVED, "");
  writeFileSync(${JSON.stringify(join(t.main, name))}, ${JSON.stringify(moved)});
  execFileSync("git", ["add", "."], { cwd: ${JSON.stringify(t.main)} });
  execFileSync("git", ["commit", "-q", "-m", "moved"], { cwd: ${JSON.stringify(t.main)} });
}
`);
      t.env.MOVED = join(t.dir, "moved");
      t.work("uses", USES);
      t.commit(t.main, "a.txt", "a\n");
      const out = t.run("land", "uses", "--yes");
      assert.equal(out.status, status, out.stderr);
      assert.deepEqual(t.builds(), ["uses/web", "uses/web"]);
      assert.deepEqual(t.subjects().slice(0, 2), status ? ["moved", "chore: a.txt"] : ["feat(uses): work", "moved"]);
    }, { web: "node build.mjs && node move.mjs" });
});

test("a build that never ends is killed with what it started, the work failed", () =>
  withProject((t) => {
    const wt = t.work("hang", { "web/hang.mjs": `import { appendFileSync, mkdirSync } from "node:fs";\nmkdirSync("dist", { recursive: true });\nsetInterval(() => appendFileSync("dist/beat.txt", "."), 50);\n` });
    t.commit(t.main, "a.txt", "a\n");
    const land = `import { land } from ${JSON.stringify(pathToFileURL(script).href)}; console.log(JSON.stringify(await land(["hang"], { yes: true, buildSeconds: 3 })))`;
    const out = spawnSync(process.execPath, ["--input-type=module", "-e", land], { cwd: t.main, encoding: "utf8", env: t.env });
    assert.equal(out.status, 0, out.stderr);
    const { results, exitCode } = JSON.parse(out.stdout);
    assert.equal(exitCode, 8);
    assert.match(results[0].reason, /^web does not compile .*timed out after 3 s/);
    const beats = () => readFileSync(join(wt, "web/dist/beat.txt"), "utf8").length;
    const before = beats();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    assert.equal(beats(), before, "nothing writes any more");
  }, { web: "node hang.mjs" }));
