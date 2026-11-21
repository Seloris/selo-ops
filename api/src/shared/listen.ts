import { createHash } from "node:crypto";
import { createServer, type RequestListener, type Server } from "node:http";
import { createServer as createNetServer, type Server as NetServer } from "node:net";
import { resolve } from "node:path";

// PGlite allows one process per data folder: the port is bound before the database opens, so that a second API on the
// same checkout (two `npm run dev` restarted by the same save) stops at once instead of writing into the folder the first
// one holds, which loses that one's rows. Express 5's `app.listen` hands EADDRINUSE to its callback and runs on.
export async function bindPort(port: number, host: string): Promise<{ server: Server; serve: (app: RequestListener) => void }> {
  let handler: RequestListener = (_req, res) => res.writeHead(503, { "Retry-After": "1" }).end();
  const server = createServer((req, res) => handler(req, res));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return { server, serve: (app) => (handler = app) };
}

// The exit code of an API that finds its data folder held, which the desktop app reads (`desktop` FR-08).
export const DATA_FOLDER_HELD_EXIT = 75;

// The port alone no longer guards the folder: the desktop app's API (`desktop` BR-03) and a dev slot's run from the same
// checkout share it on two ports. A pipe named after the folder is held for the process's life and freed by the OS
// however it ends (`taskkill /F` included); a second listener gets EADDRINUSE. shortcut: Windows pipes and Linux's
// abstract sockets only (no macOS); a lock file once another OS runs the API.
export async function lockDataDir(dataDir: string): Promise<NetServer> {
  const key = createHash("sha256").update(resolve(dataDir).replace(/\\/g, "/").toLowerCase()).digest("hex").slice(0, 32);
  const name = `selo-ops-pglite-${key}`;
  const server = createNetServer((socket) => socket.destroy());
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    server.listen(process.platform === "win32" ? `\\\\.\\pipe\\${name}` : `\0${name}`, () => {
      server.off("error", reject);
      done();
    });
  });
  // The HTTP server keeps the process alive; the lock must not.
  return server.unref();
}
