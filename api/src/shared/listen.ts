import { createServer, type RequestListener, type Server } from "node:http";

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
