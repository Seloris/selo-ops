import { describe, expect, it } from "vitest";
import { actionErrorText, actionsOf, appKey, defaultName, embeddedOf, frameSrcOf, guideStateOf, keptOpenKey, nameOf, projectsOf, shownOf, type App } from "./apps.ts";

const app = (over: Partial<App> = {}): App => ({
  projectId: "p1",
  projectName: "shop",
  component: "web",
  name: null,
  description: null,
  isShown: true,
  url: "http://localhost:5173",
  state: "stopped",
  startedAt: null,
  lastLine: null,
  isLocked: false,
  heldBy: null,
  stopSession: null,
  ...over,
});

describe("app names", () => {
  it("reads « {projet} · {composant} » until the person names it", () => {
    expect(defaultName(app())).toBe("shop · web");
    expect(nameOf(app())).toBe("shop · web");
    expect(nameOf(app({ name: "Boutique" }))).toBe("Boutique");
  });

  it("keys an app by its project and its component", () => {
    expect(appKey(app())).not.toBe(appKey(app({ component: "admin" })));
    expect(appKey(app())).not.toBe(appKey(app({ projectId: "p2" })));
  });
});

describe("the apps shown", () => {
  it("keeps the apps the person shows, by name", () => {
    const apps = [app({ component: "zeta" }), app({ component: "admin", isShown: false }), app({ component: "b", name: "Alpha" }), app({ projectName: "Été", component: "web" })];
    expect(shownOf(apps).map(nameOf)).toEqual(["Alpha", "Été · web", "shop · zeta"]);
  });

  it("shows none by default", () => {
    expect(shownOf([app({ isShown: false })])).toEqual([]);
    expect(shownOf([])).toEqual([]);
  });
});

describe("the apps by project", () => {
  it("groups every app under its project, projects and components by name", () => {
    const groups = projectsOf([app({ projectId: "p2", projectName: "zoo", component: "web" }), app({ component: "web", isShown: false }), app({ component: "admin" })]);
    expect(groups.map((g) => g.projectName)).toEqual(["shop", "zoo"]);
    expect(groups[0]?.apps.map((a) => a.component)).toEqual(["admin", "web"]);
  });
});

describe("a card's actions", () => {
  it("offers « Démarrer » to a stopped or crashed app", () => {
    expect(actionsOf(app({ state: "stopped" }))).toEqual(["start"]);
    expect(actionsOf(app({ state: "crashed" }))).toEqual(["start"]);
  });

  it("offers « Ouvrir » and « Arrêter » to a running or starting app", () => {
    expect(actionsOf(app({ state: "running" }))).toEqual(["open", "stop"]);
    expect(actionsOf(app({ state: "starting" }))).toEqual(["open", "stop"]);
  });

  it("offers no « Ouvrir » without a URL", () => {
    expect(actionsOf(app({ state: "running", url: null }))).toEqual(["stop"]);
  });

  it("offers « Ouvrir » alone to a locked app", () => {
    expect(actionsOf(app({ state: "running", isLocked: true }))).toEqual(["open"]);
    expect(actionsOf(app({ state: "running", isLocked: true, url: null }))).toEqual([]);
  });

  it("offers no « Démarrer » while a worktree holds the project's fixed ports", () => {
    expect(actionsOf(app({ state: "stopped", heldBy: { branch: "claude/menus", components: ["api"] } }))).toEqual([]);
  });
});

describe("the app opened in Selo Ops", () => {
  it("is the app of the key while it can be opened", () => {
    const running = app({ state: "running" });
    expect(embeddedOf([app({ component: "admin" }), running], appKey(running))).toBe(running);
    expect(embeddedOf([app({ state: "starting" })], appKey(app()))?.state).toBe("starting");
    expect(embeddedOf([app({ state: "running", isLocked: true })], appKey(app()))?.isLocked).toBe(true);
  });

  it("closes once its app stops, crashes, loses its URL or leaves the list", () => {
    expect(embeddedOf([app({ state: "stopped" })], appKey(app()))).toBeNull();
    expect(embeddedOf([app({ state: "crashed" })], appKey(app()))).toBeNull();
    expect(embeddedOf([app({ state: "running", url: null })], appKey(app()))).toBeNull();
    expect(embeddedOf([], appKey(app()))).toBeNull();
  });

  it("is none while no app is opened", () => {
    expect(embeddedOf([app({ state: "running" })], null)).toBeNull();
  });
});

describe("the key of the app opened in Selo Ops", () => {
  it("is kept while its app can be opened", () => {
    expect(keptOpenKey([app({ state: "running" })], appKey(app()))).toBe(appKey(app()));
  });

  it("is dropped once the view closed by itself, so a restart does not reopen it", () => {
    const key = keptOpenKey([app({ state: "crashed" })], appKey(app()));
    expect(key).toBeNull();
    expect(embeddedOf([app({ state: "running" })], key)).toBeNull();
    expect(keptOpenKey([app({ state: "running", url: null })], appKey(app()))).toBeNull();
    expect(keptOpenKey([app({ state: "running" })], null)).toBeNull();
  });
});

describe("the frame's address", () => {
  const url = "http://localhost:4322/board?x=1#top";
  const local = { protocol: "http:", hostname: "127.0.0.1" };
  const refused = { isEmbeddable: false, proxyPort: 51234 };

  it("shows the app itself when it can be embedded, or when the check failed", () => {
    expect(frameSrcOf(url, { isEmbeddable: true, proxyPort: null }, local)).toBe(url);
    expect(frameSrcOf(url, undefined, local)).toBe(url);
  });

  it.each([
    ["127.0.0.1", "http://127.0.0.1:51234/board?x=1#top"],
    ["localhost", "http://localhost:51234/board?x=1#top"],
    ["LocalHost", "http://localhost:51234/board?x=1#top"],
    ["[::1]", "http://[::1]:51234/board?x=1#top"],
  ])("shows a refusing app through its proxy on the page's own name %s, its path kept", (hostname, expected) => {
    expect(frameSrcOf(url, refused, { protocol: "http:", hostname })).toBe(expected);
  });

  it.each([
    ["no proxy", { isEmbeddable: false, proxyPort: null }, local],
    ["a page reached from another machine", refused, { protocol: "http:", hostname: "selo-pc" }],
    ["a page served over HTTPS", refused, { protocol: "https:", hostname: "localhost" }],
  ])("shows the refusal with %s", (_case, frame, page) => {
    expect(frameSrcOf(url, frame, page)).toBeNull();
  });
});

describe("an app in an add's guide (projects FR-48)", () => {
  const heldBy = { branch: "due-date", components: ["web"] };

  it.each([
    ["stopped", app(), "start"],
    ["crashed", app({ state: "crashed" }), "start"],
    ["starting", app({ state: "starting" }), "starting"],
    ["running", app({ state: "running" }), "open"],
    ["running with no URL", app({ state: "running", url: null }), "running"],
    ["held by a worktree", app({ heldBy }), "held"],
    ["running while a worktree holds the ports", app({ state: "running", heldBy }), "open"],
    ["locked", app({ isLocked: true }), "open"],
    ["locked with no URL", app({ isLocked: true, url: null }), "running"],
  ] as const)("%s", (_case, a, expected) => {
    expect(guideStateOf(a)).toBe(expected);
  });
});

describe("a start refused", () => {
  const refusal = { code: null, held: null, heldBy: null, message: "" };

  it("names the program on the port, or the worktree holding the fixed ports", () => {
    expect(actionErrorText({ ...refusal, code: "port_held", held: { port: 5173, program: "node", pid: 42 } })).toBe("Port 5173 pris par un autre programme node · pid 42 : libère-le, puis réessaie.");
    expect(actionErrorText({ ...refusal, code: "fixed_ports_held", heldBy: { branch: null, components: ["api", "web"] } })).toContain("tenus par — (api, web)");
    expect(actionErrorText({ ...refusal, code: "fixed_ports_held", heldBy: { branch: "claude/menus", components: [] } })).toContain("L’instance est à claude/menus");
    expect(actionErrorText({ ...refusal, code: "instance_in_test", message: "Tags" })).toBe("L’instance est à Tags pour son test navigateur.");
  });

  it("gives another failure's message, or says it is unknown", () => {
    expect(actionErrorText({ ...refusal, message: "spawn ENOENT" })).toBe("spawn ENOENT");
    expect(actionErrorText(refusal)).toBe("erreur inconnue");
  });
});
