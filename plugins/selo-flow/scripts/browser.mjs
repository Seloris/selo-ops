#!/usr/bin/env node
// A headless Edge or Chrome for a browser test, driven from the shell: for a session without Claude in Chrome nor
// the built-in browser. No dependency.
//   node browser.mjs {command} [then {command}]…   prints what each command saw; stops at the first that fails, exit 1
//   (`--help` lists the commands)
// `open` starts one browser per session and folder it is run from (`--name` for a second one), later calls drive it, `close` ends
// it. A keeper process holds it on a pipe (`--remote-debugging-pipe`): the browser quits by itself when the pipe breaks,
// so a keeper killed outright leaves none behind, and no port is open for anyone to attach to. The keeper closes it
// after 10 minutes without a command (`--idle {seconds}`).
// Its profile is its own, in the temp folder, deleted at the end: the person's browser and sign-ins are never touched.
// It reaches this machine only: every other host fails to resolve, redirects and subresources included.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FOLDER = join(tmpdir(), "selo-browser");
const SHOTS = join(FOLDER, "shots");
const KEPT_MS = 2 * 24 * 3600 * 1000;
const IDLE_SECONDS = 600;
const FIND_MS = 5000; // how long a command waits for its target to show
const ANSWER_MS = 30000;
const TEXT_CAP = 12000;
const HEIGHT = 900;
const win = process.platform === "win32";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const USAGE = `usage: node browser.mjs {command} [then {command}]…
  open {url} [--width {px}] [--theme light|dark] [--name {name}] [--idle {s}]   this machine's addresses only
  click {target} [{n}]          a real click; the n-th when several match
  type {target} {text} [{n}]    replaces the field's value; a select takes its option's label
  press {key}                   Enter, Escape, Tab, ArrowDown, Control+K…
  wait {target}                 until it shows, 15 s at most
  text [{target}]               the page's text, or the target's
  controls                      what can be clicked or typed in, by name
  measure [{target}]            size, place, font and colours; alone: what overflows the page's width
  shot [{name}]                 a screenshot, its path printed
  width {px} | theme {light|dark}
  js {expression}               its value, awaited
  errors                        the console's errors since the last call
  close
A target: a visible name or text (its label, placeholder, aria-label), or css={selector}.`;
const ARGS = { open: [1, 1], click: [1, 2], type: [2, 3], press: [1, 1], wait: [1, 1], text: [0, 1], controls: [0, 0], measure: [0, 1], shot: [0, 1], width: [1, 1], theme: [1, 1], js: [1, 1], errors: [0, 0], close: [0, 0] };

export function isLocal(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  } catch {
    return false;
  }
}

export function browserPath() {
  const at = (bases, ...rest) => bases.filter(Boolean).map((base) => join(base, ...rest));
  const { PROGRAMFILES, LOCALAPPDATA, PATH = "" } = process.env;
  const programs = [process.env["PROGRAMFILES(X86)"], PROGRAMFILES, LOCALAPPDATA];
  const candidates = win
    ? [...at(programs, "Microsoft", "Edge", "Application", "msedge.exe"), ...at(programs, "Google", "Chrome", "Application", "chrome.exe")]
    : process.platform === "darwin"
      ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
      : ["google-chrome", "microsoft-edge", "chromium", "chromium-browser"].flatMap((name) => at(PATH.split(delimiter), name));
  return candidates.find((path) => existsSync(path)) ?? null;
}

// The commands and options of a call; throws what is wrong with it.
export function parse(args) {
  const options = { name: "", idle: IDLE_SECONDS };
  const steps = [[]];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "then") steps.push([]);
    else if (["--width", "--theme", "--name", "--idle"].includes(args[i]) && steps.at(-1)[0] === "open") options[args[i].slice(2)] = args[++i];
    else if (args[i] === "--name") options.name = args[++i];
    else steps.at(-1).push(args[i]);
  }
  const checkWidth = (width) => {
    if (!(width >= 200 && width <= 4000)) throw new Error("width: 200 to 4000");
  };
  const checkTheme = (theme) => {
    if (!["light", "dark"].includes(theme)) throw new Error("theme: light or dark");
  };
  for (const [command, ...rest] of steps) {
    const [min, max] = ARGS[command] ?? [];
    if (min === undefined) throw new Error(`unknown command: ${command ?? "(none)"}`);
    if (rest.length < min || rest.length > max) throw new Error(`${command}: ${rest.length} argument(s) given, ${min === max ? min : `${min} to ${max}`} expected (quote a text with spaces)`);
    if (command === "open" && !isLocal(rest[0])) throw new Error(`open: ${rest[0]} is refused, this machine's addresses only (http://localhost, 127.0.0.1, [::1])`);
    if (command === "width") checkWidth(rest[0]);
    if (command === "theme") checkTheme(rest[0]);
    if (command === "shot" && rest[0] && !/^[\w-]+$/.test(rest[0])) throw new Error("shot: a name of letters, digits and hyphens, no path");
  }
  if (steps.slice(0, -1).some(([command]) => command === "close")) throw new Error("close: the last command of a call");
  if ("width" in options) checkWidth(options.width);
  if ("theme" in options) checkTheme(options.theme);
  if (!(options.idle > 0)) throw new Error("--idle: a number of seconds");
  return { steps, options };
}

// ---- In the page: these run there, from their source.

function pageTools() {
  const flat = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true });
  };
  const nameOf = (el) => {
    const by = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => id && document.getElementById(id)?.textContent);
    const isButton = el.tagName === "INPUT" && /^(button|submit|reset)$/.test(el.type);
    const own = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? (isButton ? el.value : "") : el.innerText;
    return [flat(by.join(" ")), el.getAttribute("aria-label"), [...(el.labels ?? [])].map((l) => l.innerText).join(" "), own, el.placeholder, el.title, el.querySelector?.("img[alt]")?.alt].map(flat).find(Boolean) ?? "";
  };
  const FIELDS = "input:not([type=hidden]),textarea,select,[contenteditable=''],[contenteditable=true]";
  const CONTROLS = `a[href],button,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[tabindex]:not([tabindex='-1']),${FIELDS}`;
  const all = (selector) => [...document.querySelectorAll(selector)].filter(isVisible);
  const innermost = (els) => els.filter((el) => !els.some((other) => other !== el && el.contains(other)));
  // kind: "field" (typed in), "control" (clicked), "any" (read). An exact name first, then one that holds the text.
  const find = (target, kind) => {
    if (target.startsWith("css=")) return all(target.slice(4));
    const wanted = flat(target).toLowerCase();
    const pools = kind === "field" ? [FIELDS] : [CONTROLS, "body *"];
    for (const pool of pools) {
      const named = all(pool).map((el) => [el, (pool === "body *" ? flat(el.innerText) : nameOf(el)).toLowerCase()]);
      for (const isMatch of [(name) => name === wanted, (name) => name.includes(wanted)]) {
        const found = innermost(named.filter(([, name]) => isMatch(name)).map(([el]) => el));
        // A label and its field are one target.
        if (found.length) return found.filter((el) => !(el.tagName === "LABEL" && el.control && found.includes(el.control)));
      }
    }
    return [];
  };
  const kindOf = (el) => el.getAttribute("role") ?? (el.tagName === "A" ? "link" : el.tagName === "INPUT" ? `input ${el.type}` : el.tagName.toLowerCase());
  const say = (el) => `${kindOf(el)} « ${nameOf(el).slice(0, 80)} »`;
  const stateOf = (el) =>
    [
      el.matches(":disabled,[aria-disabled=true]") && "disabled",
      (el.checked || el.getAttribute("aria-checked") === "true") && "checked",
      (el.getAttribute("aria-selected") === "true" || (el.getAttribute("aria-current") ?? "false") !== "false") && "current",
      el.getAttribute("aria-expanded") === "true" && "expanded",
      el.type !== "password" && el.matches("input:not([type=checkbox],[type=radio]),textarea,select") && el.value && `= ${JSON.stringify((el.tagName === "SELECT" ? el.selectedOptions[0]?.text : el.value)?.slice(0, 60))}`,
    ].filter(Boolean);
  // The one element meant, or what to say instead.
  const one = (target, kind, n) => {
    const found = find(target, kind);
    if (!found.length) return { missing: true };
    if (n) return found[n - 1] ? { el: found[n - 1] } : { error: `only ${found.length} match « ${target} »` };
    if (found.length > 1) return { error: `${found.length} match « ${target} », add its number:\n${found.slice(0, 10).map((el, i) => `  ${i + 1}. ${say(el)}`).join("\n")}` };
    return { el: found[0] };
  };
  return { all, CONTROLS, find, flat, isVisible, one, say, stateOf };
}

const PAGE = {
  has: (t, target) => t.find(target, "any").length > 0,
  point(t, target, n) {
    const { el, ...rest } = t.one(target, "control", n);
    if (!el) return rest;
    if (el.matches(":disabled,[aria-disabled=true]")) return { error: `${t.say(el)} is disabled` };
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = (el.getClientRects()[0] ?? el.getBoundingClientRect());
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    if (!top) return { error: `${t.say(el)} is outside the window` };
    if (!el.contains(top) && !top.contains(el) && top.closest("label")?.control !== el) return { error: `${t.say(el)} is covered by ${t.say(top)}` };
    return { x, y, said: t.say(el) };
  },
  focus(t, target, n, text) {
    const { el, ...rest } = t.one(target, "field", n);
    if (!el) return rest;
    if (el.matches(":disabled,[readonly]")) return { error: `${t.say(el)} cannot be typed in` };
    if (el.type === "file") return { error: `${t.say(el)}: a file field is not handled` };
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.focus();
    const isSelect = el.tagName === "SELECT";
    if (isSelect || /^(date|time|month|week|datetime-local|color|range)$/.test(el.type)) {
      const option = isSelect && [...el.options].find((o) => t.flat(o.text) === t.flat(text));
      if (isSelect && !option) return { error: `no option « ${text} »: ${[...el.options].map((o) => o.text).join(", ")}` };
      // The prototype's setter: a framework overrides the element's own to miss a change made by code.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, option ? option.value : text);
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
      return { isDone: true, said: t.say(el) };
    }
    if (el.select) el.select();
    else getSelection().selectAllChildren(el);
    return { said: t.say(el) };
  },
  state: (t, target, n) => {
    const el = t.find(target, "field")[(n || 1) - 1];
    return el ? t.stateOf(el).join(", ") : "";
  },
  text(t, target) {
    if (!target) return { text: document.body.innerText };
    const found = t.find(target, "any");
    return found.length ? { text: found.map((el) => el.innerText || el.value || "").join("\n---\n") } : { missing: true };
  },
  controls: (t) => t.all(t.CONTROLS).filter((el) => !(el.tagName === "LABEL" && el.control)).map((el) => [t.say(el), ...t.stateOf(el)].join(" ")),
  measure(t, target) {
    const place = (el) => {
      const r = el.getBoundingClientRect();
      return `${t.say(el)} · ${Math.round(r.width)}×${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}`;
    };
    if (!target) {
      const width = document.documentElement.clientWidth;
      const isClipped = (el) => {
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
        return false;
      };
      const over = t.all("body *").filter((el) => el.getBoundingClientRect().right > width + 1 && !isClipped(el));
      const outer = over.filter((el) => !over.includes(el.parentElement));
      return { lines: [`window ${innerWidth}×${innerHeight} · page ${document.documentElement.scrollWidth}×${document.documentElement.scrollHeight}`, outer.length ? `${outer.length} past the right edge:` : "nothing past the right edge", ...outer.slice(0, 10).map(place)] };
    }
    const found = t.find(target, "any");
    if (!found.length) return { missing: true };
    const lines = found.slice(0, 10).map((el) => {
      const s = getComputedStyle(el);
      return `${place(el)} · font ${s.fontSize}/${s.lineHeight} ${s.fontWeight} · color ${s.color} on ${s.backgroundColor} · padding ${s.padding} · radius ${s.borderRadius}`;
    });
    return { lines: found.length > 10 ? [...lines, `… ${found.length - 10} more`] : lines };
  },
  // Resolves once the page has stopped changing for a moment, or after 2 s of changes.
  settle: () =>
    new Promise((done) => {
      const end = () => (observer.disconnect(), done(true));
      let quiet = setTimeout(end, 250);
      const observer = new MutationObserver(() => (clearTimeout(quiet), (quiet = setTimeout(end, 250))));
      observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
      setTimeout(end, 2000);
    }),
};

// ---- The keeper: one process, one browser.

const KEYS = { Enter: [13, "\r"], Escape: [27], Tab: [9], Backspace: [8], Delete: [46], Space: [32, " "], Home: [36], End: [35], PageUp: [33], PageDown: [34], ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40] };
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

async function keep(socket, { width = 1440, theme = "light", idle }) {
  const profile = join(FOLDER, `profile-${process.pid}-${Date.now()}`);
  mkdirSync(profile, { recursive: true });
  const child = spawn(
    browserPath(),
    [
      "--headless=new",
      "--remote-debugging-pipe",
      `--user-data-dir=${profile}`,
      "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1 , EXCLUDE [::1]",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--mute-audio",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true },
  );
  const [, , , toBrowser, fromBrowser] = child.stdio;
  toBrowser.on("error", () => {}); // gone: `exit` says it
  const waiting = new Map();
  let calls = 0;
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((done, fail) => {
      const id = ++calls;
      const timer = setTimeout(() => (waiting.delete(id), fail(new Error(`the browser does not answer (${method})`))), ANSWER_MS);
      waiting.set(id, (m) => (clearTimeout(timer), waiting.delete(id), m.error ? fail(new Error(m.error.message)) : done(m.result)));
      toBrowser.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

  const pages = []; // the tabs open, the last one driven
  const view = { width: Number(width), theme };
  let errors = [];
  let notes = [];
  let onLoad = null;
  const applyView = async (page) => {
    await send("Emulation.setDeviceMetricsOverride", { width: view.width, height: HEIGHT, deviceScaleFactor: 1, mobile: false }, page);
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: view.theme }] }, page);
  };
  const EVENTS = {
    "Target.attachedToTarget": async ({ sessionId, targetInfo }) => {
      if (targetInfo.type !== "page") return;
      if (pages.length) notes.push(`a new tab opened: ${targetInfo.url || "(blank)"}, now driven`);
      pages.push(sessionId);
      await Promise.all(["Page.enable", "Runtime.enable", "Log.enable"].map((method) => send(method, {}, sessionId)));
      await applyView(sessionId);
    },
    "Target.detachedFromTarget": ({ sessionId }) => {
      if (pages.includes(sessionId)) pages.splice(pages.indexOf(sessionId), 1);
    },
    "Page.loadEventFired": () => onLoad?.(),
    "Page.javascriptDialogOpening": async ({ type, message }, page) => {
      notes.push(`${type} « ${message} » accepted`);
      await send("Page.handleJavaScriptDialog", { accept: true }, page);
    },
    "Runtime.consoleAPICalled": ({ type, args }) => {
      if (type === "error" || type === "assert") errors.push(args.map((a) => a.value ?? a.description ?? a.type).join(" "));
    },
    "Runtime.exceptionThrown": ({ exceptionDetails: e }) => errors.push(`uncaught: ${e.exception?.description ?? e.text}`),
    "Log.entryAdded": ({ entry }) => {
      if (entry.level !== "error") return;
      const isRefused = /ERR_NAME_NOT_RESOLVED/.test(entry.text) && !isLocal(entry.url);
      errors.push(isRefused ? `not loaded, outside this machine: ${entry.url}` : [entry.text, entry.url].filter(Boolean).join(" · "));
    },
  };
  let rest = "";
  fromBrowser.setEncoding("utf8").on("data", (chunk) => {
    const messages = (rest + chunk).split("\0");
    rest = messages.pop();
    for (const message of messages.map((m) => JSON.parse(m))) {
      if (message.id) waiting.get(message.id)?.(message);
      else Promise.resolve(EVENTS[message.method]?.(message.params, message.sessionId)).catch(() => {}); // a tab closed meanwhile
    }
  });

  let isStopping = false;
  const stop = async () => {
    isStopping = true;
    server.close();
    const isGone = child.exitCode !== null || child.signalCode !== null;
    const gone = isGone || new Promise((done) => child.once("exit", done));
    if (!isGone) send("Browser.close").catch(() => {});
    if (!isGone) await Promise.race([gone, sleep(5000)]);
    if (child.exitCode === null && child.signalCode === null) {
      if (win) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore", windowsHide: true });
      else child.kill("SIGKILL");
    }
    // Its last helper processes let go of the profile a moment after it; what stays is deleted by a next `open`.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    } catch {
      // still held
    }
  };
  const stopAndExit = () => isStopping || stop().finally(() => process.exit());

  const evaluate = async (expression) => {
    if (!pages.length) throw new Error("no tab is open: open {url}");
    const { result, exceptionDetails: e } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, pages.at(-1));
    if (e) throw new Error(e.exception?.description?.split("\n")[0] ?? e.text);
    return result.value;
  };
  const inPage = (name, ...args) => evaluate(`({${PAGE[name].toString().replace(/^(?!\w+\()/, `${name}: `)}}).${name}((${pageTools})(), ...${JSON.stringify(args)})`);
  // Asks the page until its target shows. A page being replaced has no answer yet: asked again.
  const whenFound = async (ms, target, ask) => {
    const end = Date.now() + ms;
    for (;;) {
      let failure = null;
      const answer = await ask().catch((e) => ((failure = e), { missing: true }));
      if (answer.error) throw new Error(answer.error);
      if (!answer.missing) return answer;
      if (Date.now() > end) {
        if (failure) throw failure;
        throw new Error(`« ${target} » is not on the page (\`controls\` or \`text\` tells what is)`);
      }
      await sleep(100);
    }
  };
  const settle = async () => {
    await sleep(50); // a navigation starts just after the click that asks for it
    await inPage("settle").catch(() => sleep(200).then(() => inPage("settle").catch(() => {})));
  };
  const key = async (page, type, name, code, text, modifiers) =>
    send("Input.dispatchKeyEvent", { type, key: name === "Space" ? " " : name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: code, text, modifiers }, page);
  const press = async (combo) => {
    const parts = combo === "+" ? ["+"] : combo.split("+");
    const name = parts.pop();
    const modifiers = parts.reduce((sum, part) => sum | (MODIFIERS[part] ?? NaN), 0);
    if ((!KEYS[name] && name.length !== 1) || parts.some((part) => !MODIFIERS[part])) throw new Error(`press: unknown key ${combo} (${[...Object.keys(KEYS), ...Object.keys(MODIFIERS)].join(", ")}, or one character)`);
    const [code, text] = KEYS[name] ?? [name.toUpperCase().charCodeAt(0), name];
    const typed = modifiers & ~MODIFIERS.Shift ? undefined : text;
    await key(pages.at(-1), typed ? "keyDown" : "rawKeyDown", name, code, typed, modifiers);
    await key(pages.at(-1), "keyUp", name, code, undefined, modifiers);
  };

  const COMMANDS = {
    async open(url) {
      if (!pages.length) throw new Error("no tab is open: close, then open again");
      const loaded = new Promise((done) => (onLoad = done));
      const { errorText, loaderId } = await send("Page.navigate", { url }, pages.at(-1));
      if (errorText) throw new Error(`${url} did not load: ${errorText}${errorText.includes("NAME_NOT_RESOLVED") ? " (it leads outside this machine)" : ""}`);
      if (loaderId) await Promise.race([loaded, sleep(15000)]); // none: a move within the page
      // A dev server's first load builds the scripts that draw the page: an empty one is given time, never refused.
      for (const end = Date.now() + 15000; Date.now() < end && !(await evaluate("document.body.innerText.trim()").catch(() => "")); ) await sleep(100);
      await settle();
      return `${await evaluate("document.title + ' · ' + location.href")} · ${view.width} px · ${view.theme}`;
    },
    async click(target, n) {
      const { x, y, said } = await whenFound(FIND_MS, target, () => inPage("point", target, Number(n)));
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 }, pages.at(-1));
      await settle();
      return `clicked ${said}`;
    },
    async type(target, text, n) {
      const { isDone, said } = await whenFound(FIND_MS, target, () => inPage("focus", target, Number(n), text));
      if (!isDone && text) await send("Input.insertText", { text }, pages.at(-1));
      else if (!isDone) await press("Backspace");
      await settle();
      return `typed in ${said} ${await inPage("state", target, Number(n)).catch(() => "")}`.trimEnd();
    },
    async press(combo) {
      await press(combo);
      await settle();
      return `pressed ${combo}`;
    },
    async wait(target) {
      await whenFound(15000, target, async () => ({ missing: !(await inPage("has", target)) }));
      return `« ${target} » shows`;
    },
    async text(target) {
      const { text } = await whenFound(FIND_MS, target, () => inPage("text", target ?? null));
      return text.length > TEXT_CAP ? `${text.slice(0, TEXT_CAP)}\n… ${text.length - TEXT_CAP} characters more: text {target}` : text;
    },
    async controls() {
      const lines = await inPage("controls");
      return [...lines.slice(0, 150), ...(lines.length > 150 ? [`… ${lines.length - 150} more`] : [])].join("\n") || "none";
    },
    measure: async (target) => (await whenFound(FIND_MS, target, () => inPage("measure", target ?? null))).lines.join("\n"),
    async shot(name = `shot-${Date.now()}`) {
      const { data } = await send("Page.captureScreenshot", { format: "png" }, pages.at(-1));
      mkdirSync(SHOTS, { recursive: true });
      const file = join(SHOTS, `${name}.png`);
      writeFileSync(file, Buffer.from(data, "base64"));
      return file;
    },
    async width(px) {
      view.width = Number(px);
      await applyView(pages.at(-1));
      await settle();
      return `${px} px`;
    },
    async theme(name) {
      view.theme = name;
      await applyView(pages.at(-1));
      await settle();
      return name;
    },
    async js(expression) {
      const value = JSON.stringify(await evaluate(expression)) ?? "undefined";
      await settle();
      return value.slice(0, TEXT_CAP);
    },
    async errors() {
      const said = errors.slice(0, 40).map((e) => e.slice(0, 500));
      if (errors.length > 40) said.push(`… ${errors.length - 40} more`);
      errors = [];
      return said.join("\n") || "no console error";
    },
    async close() {
      await stop();
      return "closed";
    },
  };

  const answer = async ({ steps, options }) => {
    const said = [];
    let isOk = true;
    if (options.width) view.width = Number(options.width);
    if (options.theme) view.theme = options.theme;
    if ((options.width || options.theme) && pages.length) await applyView(pages.at(-1));
    for (const [command, ...args] of steps) {
      try {
        said.push(await COMMANDS[command](...args));
      } catch (e) {
        said.push(`FAILED ${command} ${args.join(" ")}: ${e.message}`);
        isOk = false;
      }
      said.push(...notes);
      notes = [];
      if (!isOk) break;
    }
    if (errors.length && !isStopping) said.push(`(${errors.length} console error${errors.length > 1 ? "s" : ""}: errors)`);
    return { isOk, said: said.join("\n") };
  };

  let idleTimer;
  const rearm = () => (clearTimeout(idleTimer), (idleTimer = setTimeout(stopAndExit, idle * 1000)));
  let queue = Promise.resolve();
  const server = createServer((client) => {
    let asked = "";
    client.on("error", () => {}); // its caller went away
    // One line asks: a Windows pipe has no half-close to end a request with.
    client.setEncoding("utf8").on("data", (d) => {
      asked += d;
      if (!asked.endsWith("\n")) return;
      queue = queue.then(async () => {
        clearTimeout(idleTimer);
        const reply = await (async () => answer(JSON.parse(asked)))().catch((e) => ({ isOk: false, said: `FAILED: ${e.message}` }));
        client.end(JSON.stringify(reply), () => isStopping && process.exit());
        if (!isStopping) rearm();
      });
    });
  });
  child.on("error", (e) => (process.send?.({ error: `the browser did not start: ${e.message}` }), process.exit(1)));
  child.on("exit", stopAndExit);
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, stopAndExit);

  await send("Browser.setDownloadBehavior", { behavior: "deny" });
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  for (let i = 0; !pages.length && i < 100; i++) await sleep(50);
  if (!win) rmSync(socket, { force: true }); // left by a keeper killed outright
  await new Promise((done, fail) => server.once("error", fail).listen(socket, done));
  rearm();
  process.send?.({ isReady: true });
}

// ---- The caller.

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

// The profiles of keepers killed outright, and old screenshots.
function sweep() {
  const listed = (folder) => (existsSync(folder) ? readdirSync(folder) : []);
  for (const name of listed(FOLDER)) {
    const pid = /^profile-(\d+)-/.exec(name)?.[1];
    if (pid && !isAlive(Number(pid)))
      try {
        rmSync(join(FOLDER, name), { recursive: true, force: true });
      } catch {
        // still held: the next one
      }
  }
  for (const name of listed(SHOTS))
    try {
      if (Date.now() - statSync(join(SHOTS, name)).mtimeMs > KEPT_MS) rmSync(join(SHOTS, name), { force: true });
    } catch {
      // another session removed it first
    }
}

// The keeper's answer; null when there is none.
const ask = (socket, request) =>
  new Promise((done, fail) => {
    const client = createConnection(socket, () => client.write(`${JSON.stringify(request)}\n`));
    let said = "";
    client.setEncoding("utf8").on("data", (d) => (said += d));
    client.on("end", () => (said ? done(JSON.parse(said)) : fail(new Error("the browser closed meanwhile: open again"))));
    client.on("error", (e) => (["ENOENT", "ECONNREFUSED"].includes(e.code) ? done(null) : fail(new Error("the browser closed meanwhile: open again"))));
  });

const start = (socket, options) =>
  new Promise((done, fail) => {
    const keeper = spawn(process.execPath, [fileURLToPath(import.meta.url), "--keep", socket, JSON.stringify(options)], { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    keeper.once("message", ({ error }) => {
      keeper.disconnect();
      keeper.unref();
      if (error) fail(new Error(error));
      else done();
    });
    keeper.once("exit", () => fail(new Error("the browser did not start")));
  });

async function main(args) {
  if (!args.length || args[0] === "--help") return console.log(USAGE);
  let request;
  try {
    request = parse(args);
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const key = createHash("sha256").update([resolve("."), request.options.name, process.env.CLAUDE_CODE_SESSION_ID ?? ""].join("\n")).digest("hex").slice(0, 12);
  const socket = win ? `\\\\.\\pipe\\selo-browser-${key}` : join(FOLDER, `${key}.sock`);
  try {
    let reply = await ask(socket, request);
    if (!reply && request.steps[0][0] === "close") reply = { isOk: true, said: "no browser is open" };
    if (!reply) {
      if (request.steps[0][0] !== "open") throw new Error("no browser is open from this folder: open {url}");
      if (!browserPath()) throw new Error("neither Edge nor Chrome is installed: no browser test here");
      sweep();
      await start(socket, request.options);
      reply = await ask(socket, request);
    }
    console.log(reply?.said ?? "the browser closed meanwhile: open again");
    process.exitCode = reply?.isOk ? 0 : 1;
  } catch (e) {
    console.log(`FAILED: ${e.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--keep") keep(process.argv[3], JSON.parse(process.argv[4])).catch((e) => (process.send?.({ error: e.message }), process.exit(1)));
  else await main(process.argv.slice(2));
}
