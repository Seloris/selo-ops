import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

// The machine's own loopback names: an app there is the person's own, and only such a page may reach a proxy.
export function isLoopbackUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host === "localhost" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

// Only a page on the machine's loopback (Selo Ops, wherever its port) may frame a proxied app; any website keeps refused.
export const PROXY_FRAME_ANCESTORS = "frame-ancestors 'self' http://localhost:* http://127.0.0.1:* http://[::1]:*";

// `apps` FR-07: the app's answer without what refuses Selo Ops (X-Frame-Options, CSP frame-ancestors), its own
// frame-ancestors replaced by the loopback's alone; every other header and directive kept; hop-by-hop headers are the proxy's own.
export function withoutFrameRefusal(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const out = { ...headers };
  delete out["x-frame-options"];
  delete out.connection;
  delete out["keep-alive"];
  const csp = out["content-security-policy"];
  const policies = (csp === undefined ? [] : Array.isArray(csp) ? csp : [csp])
    .flatMap((value) => value.split(","))
    .map((policy) =>
      policy
        .split(";")
        .map((d) => d.trim())
        .filter((d) => d !== "" && d.split(/\s+/)[0]?.toLowerCase() !== "frame-ancestors")
        .join("; "),
    )
    .filter((policy) => policy !== "");
  out["content-security-policy"] = [...policies, PROXY_FRAME_ANCESTORS].join(", ");
  return out;
}

// An absolute address of the app itself, under any of its loopback names, back inside the proxy; any other kept.
const intoProxy = (location: string, target: URL, own: string) => {
  if (!/^https?:\/\//i.test(location)) return location;
  const to = new URL(location);
  if (to.protocol !== target.protocol || to.port !== target.port || !isLoopbackUrl(to.href)) return location;
  return `${own}${to.pathname}${to.search}${to.hash}`;
};

// `apps` FR-07: one proxy per app origin, on a loopback port of its own, so that the app keeps its own paths; opened on
// the first « Ouvrir ici » that needs it, closed once `isStillTheApp` says no (read at most every `recheckMs`), or by
// `close`. The app sees its own Host, and its own Origin when the page is the proxy's: a request from any other page
// reaches it as that page sent it, for the app to refuse.
export function createFrameProxies({ recheckMs = 2_000 }: { recheckMs?: number } = {}) {
  const opened = new Map<string, { port: Promise<number>; server: Server; checkWith(isStillTheApp: () => Promise<boolean>): void }>();

  const close = (origin: string) => {
    const proxy = opened.get(origin);
    if (proxy === undefined) return;
    opened.delete(origin);
    proxy.server.close();
    proxy.server.closeAllConnections();
  };

  const serve = (target: URL, first: () => Promise<boolean>) => {
    let isStillTheApp = first;
    let checkedAt = -Infinity;
    let check: Promise<boolean> = Promise.resolve(true);
    // A loopback Host, and the app still the one Selo Ops started: else refused, and the proxy closes once that answer
    // went, never serving another server that took the port.
    const admits = async (req: IncomingMessage, refused: { once(event: "finish" | "close", done: () => void): unknown }) => {
      if (!isLoopbackUrl(`http://${req.headers.host ?? ""}`)) return false;
      if (performance.now() - checkedAt >= recheckMs) {
        checkedAt = performance.now();
        check = isStillTheApp().catch(() => false);
      }
      if (await check) return true;
      refused.once("close", () => close(target.origin));
      return false;
    };
    const upstreamOf = (req: IncomingMessage) => {
      const own = `http://${req.headers.host ?? ""}`;
      const headers: IncomingHttpHeaders = { ...req.headers, host: target.host };
      if (headers.origin === own) headers.origin = target.origin;
      if (headers.referer?.startsWith(`${own}/`) === true) headers.referer = target.origin + headers.referer.slice(own.length);
      return { own, upstream: request({ hostname: target.hostname.replace(/^\[|\]$/g, ""), port: target.port, method: req.method, path: req.url, headers }) };
    };

    const server = createServer((req, res) => {
      void admits(req, res).then((isAdmitted) => {
        if (!isAdmitted) {
          res.writeHead(403, { connection: "close" }).end();
          return;
        }
        const { own, upstream } = upstreamOf(req);
        upstream.on("response", (answer) => {
          const out = withoutFrameRefusal(answer.headers);
          if (out.location !== undefined) out.location = intoProxy(out.location, target, own);
          res.writeHead(answer.statusCode ?? 502, out);
          answer.pipe(res);
        });
        upstream.on("error", () => {
          if (res.headersSent) res.destroy();
          else res.writeHead(502).end();
        });
        res.on("close", () => upstream.destroy());
        req.pipe(upstream);
      });
    });

    // A WebSocket (a dev server's live reload) goes through as it is, both ways.
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      socket.on("error", () => socket.destroy());
      void admits(req, socket).then((isAdmitted) => {
        if (!isAdmitted) {
          socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          return;
        }
        const { upstream } = upstreamOf(req);
        upstream.on("upgrade", (answer, upSocket, upHead) => {
          const lines = [];
          for (let i = 0; i < answer.rawHeaders.length; i += 2) lines.push(`${answer.rawHeaders[i] ?? ""}: ${answer.rawHeaders[i + 1] ?? ""}`);
          socket.write(`HTTP/1.1 ${String(answer.statusCode)} ${answer.statusMessage ?? ""}\r\n${lines.join("\r\n")}\r\n\r\n`);
          if (upHead.length > 0) socket.write(upHead);
          if (head.length > 0) upSocket.write(head);
          upSocket.on("error", () => socket.destroy());
          socket.on("close", () => upSocket.destroy());
          upSocket.pipe(socket).pipe(upSocket);
        });
        upstream.on("response", (answer) => {
          socket.end(`HTTP/1.1 ${String(answer.statusCode)} ${answer.statusMessage ?? ""}\r\nConnection: close\r\n\r\n`);
          answer.resume();
        });
        upstream.on("error", () => socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"));
        upstream.end();
      });
    });

    const port = new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        // Never what keeps the API's process alive.
        server.unref();
        resolve((server.address() as AddressInfo).port);
      });
    });
    // The last « Ouvrir ici » says which app the origin is now.
    const checkWith = (next: () => Promise<boolean>) => {
      isStillTheApp = next;
      checkedAt = -Infinity;
    };
    return { port, server, checkWith };
  };

  return {
    portFor: (url: string, isStillTheApp: () => Promise<boolean>): Promise<number> => {
      const target = new URL(url);
      const known = opened.get(target.origin);
      if (known !== undefined) {
        known.checkWith(isStillTheApp);
        return known.port;
      }
      const proxy = serve(target, isStillTheApp);
      opened.set(target.origin, proxy);
      proxy.port.catch(() => {
        if (opened.get(target.origin) === proxy) opened.delete(target.origin);
      });
      return proxy.port;
    },
    close: (url: string) => close(new URL(url).origin),
  };
}

export type FrameProxies = ReturnType<typeof createFrameProxies>;
