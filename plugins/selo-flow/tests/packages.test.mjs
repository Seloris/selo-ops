// The packages of a landing's build check (Selo Ops #324): found up to the lockfile, the base checkout's reused by a copy.
import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isBehind, keepPackages, packagesDir, projectScripts, reusePackages } from "../scripts/packages.mjs";

const put = (path, content) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};
const read = (path) => readFileSync(path, "utf8");
const RECORD = JSON.stringify({ packages: { "libs/greet": {}, "libs/greet/node_modules/dep": {}, "node_modules/dep": {}, "node_modules/@x/greet": { resolved: "libs/greet", link: true } } });

// Two checkouts of a workspace whose lockfile is in front/: the base one installed, the worktree without packages.
const withCheckouts = async (fn) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-packages-")));
  const [main, wt] = [join(dir, "main"), join(dir, "wt")];
  const [from, to] = [join(main, "front"), join(wt, "front")];
  // npm's record, written last.
  const install = () => {
    put(join(from, "node_modules/.package-lock.json"), RECORD);
    age(join(from, "node_modules/.package-lock.json"), -5);
  };
  try {
    for (const at of [from, to]) {
      put(join(at, "package-lock.json"), "{\n}\n");
      put(join(at, "libs/greet/index.js"), at === from ? "main" : "worktree");
      mkdirSync(join(at, "apps/shop"), { recursive: true });
    }
    put(join(from, "node_modules/dep/lib/index.js"), "dep 2");
    put(join(from, "node_modules/@x/scoped/index.js"), "scoped");
    put(join(from, "node_modules/.bin/dep"), "bin");
    put(join(from, "node_modules/.prisma/client.js"), "generated");
    put(join(from, "node_modules/.cache/tool/state"), "cache");
    put(join(from, "node_modules/.vite/deps/x.js"), "cache");
    put(join(from, "libs/greet/node_modules/dep/index.js"), "dep 1");
    symlinkSync(join(from, "libs/greet"), join(from, "node_modules/@x/greet"), "junction");
    install();
    await fn({ dir, main, wt, from, to, install, reuse: () => reusePackages(from, to, main, wt) });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
};
const age = (path, seconds) => utimesSync(path, new Date(Date.now() - seconds * 1000), new Date(Date.now() - seconds * 1000));

test("the lockfile: the component's own, else the nearest above, never out of the checkout", () =>
  withCheckouts(({ dir, wt, to }) => {
    const app = join(to, "apps/shop");
    assert.equal(packagesDir(app, wt), to);
    put(join(app, "package-lock.json"), "{}");
    assert.equal(packagesDir(app, wt), app);
    put(join(dir, "package-lock.json"), "{}");
    mkdirSync(join(wt, "api"));
    assert.equal(packagesDir(join(wt, "api"), wt), null);
    put(join(wt, "package-lock.json"), "{}");
    assert.equal(packagesDir(join(wt, "api"), wt), wt);
    assert.equal(packagesDir(wt, wt), wt);
  }));

test("the same lockfile: the packages are copied, a workspace's linked to the worktree, no cache, the base checkout apart", () =>
  withCheckouts(async ({ from, to, reuse }) => {
    age(join(from, "package-lock.json"), 60);
    assert.ok(isBehind(to));
    assert.equal(await reuse(), true);
    assert.ok(isBehind(to), "not kept before the project's scripts ran");
    keepPackages(to);
    assert.ok(!isBehind(to), "nothing to do the next time");
    assert.equal(read(join(to, "node_modules/dep/lib/index.js")), "dep 2");
    assert.equal(read(join(to, "libs/greet/node_modules/dep/index.js")), "dep 1", "a workspace's own version");
    assert.equal(read(join(to, "node_modules/@x/greet/index.js")), "worktree");
    assert.equal(realpathSync.native(join(to, "node_modules/@x/greet")), join(to, "libs/greet"));
    assert.deepEqual(readdirSync(join(to, "node_modules")).sort(), [".bin", ".package-lock.json", ".prisma", "@x", "dep"]);
    writeFileSync(join(to, "node_modules/dep/lib/index.js"), "rewritten");
    put(join(to, "node_modules/.cache/tool/state"), "rewritten");
    rmSync(join(to, "node_modules"), { recursive: true });
    assert.equal(read(join(from, "node_modules/dep/lib/index.js")), "dep 2");
    assert.equal(read(join(from, "node_modules/.cache/tool/state")), "cache");
    assert.equal(read(join(from, "libs/greet/index.js")), "main");
  }));

test("a lockfile git checked out with CRLF is the same one", () =>
  withCheckouts(async ({ to, reuse }) => {
    put(join(to, "package-lock.json"), "{\r\n}\r\n");
    assert.equal(await reuse(), true);
  }));

test("nothing to reuse: another lockfile, a base checkout without packages, behind, linked, or linking out of it", async () => {
  const cases = {
    "another lockfile": ({ to }) => put(join(to, "package-lock.json"), '{ "a": 1 }\n'),
    "no lockfile in the base checkout": ({ from }) => rmSync(join(from, "package-lock.json")),
    "no packages": ({ from }) => rmSync(join(from, "node_modules"), { recursive: true }),
    "an install cut short": ({ from }) => rmSync(join(from, "node_modules/.package-lock.json")),
    "packages behind": ({ from }) => age(join(from, "node_modules/.package-lock.json"), 60),
    "an unreadable record": ({ from }) => put(join(from, "node_modules/.package-lock.json"), "{"),
    "a package gone": ({ from }) => rmSync(join(from, "node_modules/dep"), { recursive: true }),
    ...Object.fromEntries(["node_modules/dep", "node_modules/@x/scoped", "node_modules/dep/node_modules/deep", "libs/greet/node_modules/dep"].map((path) => [`an install at work, ${path} newer than npm's record`, ({ from }) => {
      mkdirSync(join(from, path), { recursive: true });
      age(join(from, "node_modules/dep"), 60);
      age(join(from, path), -60);
    }])),
    "a linked node_modules": ({ dir, from }) => {
      rmSync(join(from, "node_modules"), { recursive: true });
      put(join(dir, "shared/.package-lock.json"), RECORD);
      symlinkSync(join(dir, "shared"), join(from, "node_modules"), "junction");
    },
    "a package linked from elsewhere": ({ dir, from }) => {
      put(join(dir, "elsewhere/index.js"), "x");
      symlinkSync(join(dir, "elsewhere"), join(from, "node_modules/linked"), "junction");
    },
  };
  for (const [name, change] of Object.entries(cases))
    await withCheckouts(async (t) => {
      change(t);
      assert.equal(await t.reuse(), false, name);
      assert.ok(!existsSync(join(t.to, "node_modules")), `${name}: nothing left for npm to take for whole`);
      assert.ok(!existsSync(join(t.to, "libs/greet/node_modules")), name);
      if (t.dir && existsSync(join(t.dir, "elsewhere"))) assert.equal(read(join(t.dir, "elsewhere/index.js")), "x");
    });
});

test("packages the worktree already has are never written over", () =>
  withCheckouts(async ({ to, reuse }) => {
    put(join(to, "node_modules/mine/index.js"), "mine");
    assert.equal(await reuse(), false);
    assert.deepEqual(readdirSync(join(to, "node_modules")), ["mine"]);
  }));

const mark = (pid) => JSON.stringify({ pid, dirs: ["node_modules", "libs/greet/node_modules"] });
const ended = spawnSync(process.execPath, ["-e", "0"]).pid;

test("a tool's folder changed after the install is no install at work", () =>
  withCheckouts(async ({ from, reuse }) => {
    for (const d of [".prisma", ".cache", ".vite", ".bin"]) age(join(from, "node_modules", d), -60);
    assert.equal(await reuse(), true);
  }));

test("installed again during the copy: nothing of it is kept", async () => {
  const during = {
    "npm's record written again": ({ from }) => age(join(from, "node_modules/.package-lock.json"), -30),
    "a package replaced, the record not yet": ({ from }) => age(join(from, "node_modules/dep"), -60),
  };
  for (const [name, change] of Object.entries(during))
    await withCheckouts(async (t) => {
      const copied = t.reuse(); // its checks are done, its copy under way
      assert.ok(existsSync(join(t.to, "node_modules/.selo-copying")), name);
      change(t);
      assert.equal(await copied, false, name);
      assert.ok(!existsSync(join(t.to, "node_modules")) && !existsSync(join(t.to, "libs/greet/node_modules")), name);
    });
});

test("a copy another check is making is never touched", () =>
  withCheckouts(async ({ to, reuse }) => {
    const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
    try {
      put(join(to, "node_modules/.selo-copying"), mark(other.pid));
      put(join(to, "node_modules/half/package.json"), "{}");
      await assert.rejects(reuse(), new RegExp(`another landing \\(process ${other.pid}\\)`));
      assert.deepEqual(readdirSync(join(to, "node_modules")).sort(), [".selo-copying", "half"]);
    } finally {
      other.kill();
    }
  }));

// Held as a running program holds its folder: its working directory on Windows, a folder it may not write elsewhere.
const hold = async (path) => {
  if (process.platform !== "win32") {
    chmodSync(path, 0o555);
    return () => chmodSync(path, 0o755);
  }
  const holder = spawn(process.execPath, ["-e", "console.log(1); setTimeout(() => {}, 60000)"], { cwd: path, stdio: ["ignore", "pipe", "ignore"] });
  await once(holder.stdout, "data");
  return async () => {
    holder.kill();
    await once(holder, "exit");
  };
};

test("a cut copy that something holds stays marked, never left to npm", { skip: process.getuid?.() === 0 && "root deletes everything" }, async () => {
  for (const held of ["node_modules/half", "libs/greet/node_modules/half"])
    await withCheckouts(async ({ from, to, reuse }) => {
      put(join(to, "node_modules/.selo-copying"), mark(ended));
      for (const d of ["node_modules/half", "libs/greet/node_modules/half"]) put(join(to, d, "package.json"), "{}");
      rmSync(join(from, "node_modules/.package-lock.json"));
      const release = await hold(join(to, held));
      try {
        await assert.rejects(reuse(), /could not be deleted, something holds them .*land again/);
        assert.ok(existsSync(join(to, "node_modules/.selo-copying")), "still marked");
        assert.ok(isBehind(to));
      } finally {
        await release();
      }
      assert.equal(await reuse(), false);
      assert.ok(!existsSync(join(to, "node_modules")) && !existsSync(join(to, "libs/greet/node_modules")));
    });
});

test("an unreadable mark: cut before it copied anything", () =>
  withCheckouts(async ({ to, reuse }) => {
    put(join(to, "node_modules/.selo-copying"), "");
    assert.equal(await reuse(), true);
  }));

test("the project's own scripts, in npm's order; none for a person who turned them off", () =>
  withCheckouts(async ({ to, reuse }) => {
    assert.equal(await reuse(), true);
    assert.deepEqual(projectScripts(to), [], "no package.json");
    const own = (scripts) => put(join(to, "package.json"), JSON.stringify({ name: "root", scripts }));
    own({ build: "x", test: "x" });
    assert.deepEqual(projectScripts(to), []);
    own({ prepare: "x", postinstall: "x", preinstall: "x", prepublish: "x" });
    assert.deepEqual(projectScripts(to), ["npm run preinstall", "npm run postinstall", "npm run prepublish", "npm run prepare"]);
    own({ prepare: "x", postinstall: "x", install: "x", preinstall: "x", preprepare: "x" });
    assert.deepEqual(projectScripts(to), ["npm run install", "npm run prepare"], "npm runs their pre and post");
    put(join(to, "libs/greet/package.json"), JSON.stringify({ name: "@x/greet", scripts: { prepare: "x" } }));
    assert.deepEqual(projectScripts(to), ["npm rebuild @x/greet", "npm run install", "npm run prepare"]);
    put(join(to, ".npmrc"), "ignore-scripts=true\n");
    assert.deepEqual(projectScripts(to), []);
  }));

test("a copy cut short is behind, then deleted: copied again, or left to npm", () =>
  withCheckouts(async ({ from, to, install, reuse }) => {
    const cut = () => {
      put(join(to, "node_modules/.selo-copying"), mark(ended));
      put(join(to, "node_modules/half/package.json"), "{}");
      put(join(to, "libs/greet/node_modules/half/package.json"), "{}");
    };
    cut();
    assert.ok(isBehind(to));
    assert.equal(await reuse(), true);
    assert.ok(!existsSync(join(to, "node_modules/half")) && !existsSync(join(to, "libs/greet/node_modules/half")));
    rmSync(join(to, "node_modules"), { recursive: true });
    cut();
    rmSync(join(from, "node_modules/.package-lock.json"));
    assert.equal(await reuse(), false);
    assert.ok(!existsSync(join(to, "node_modules")) && !existsSync(join(to, "libs/greet/node_modules")));
    install();
    assert.equal(await reuse(), true);
  }));
