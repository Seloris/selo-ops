import { constants, gzip } from "node:zlib";
import type { RequestHandler } from "express";

const TEXT = /^text\/|[/+](json|javascript|xml)\b/;
// Under one network packet, nothing is won.
const MIN_BYTES = 1400;

// `desktop` BR-04: JSON and text compressed for the phone, at the lowest level: a poll's answer costs a few milliseconds
// off the main thread. Only an answer given whole to `end`, as `res.json` and `res.send` do; a streamed one has sent its
// headers by then, and is left alone.
export const compressText: RequestHandler = (req, res, next) => {
  res.vary("Accept-Encoding");
  if (req.acceptsEncodings("gzip") === false) return next();
  const end = res.end.bind(res) as (...args: unknown[]) => typeof res;
  res.end = ((...args: unknown[]) => {
    const [chunk, encoding] = args;
    const body = typeof chunk === "string" ? Buffer.from(chunk, encoding as BufferEncoding | undefined) : chunk;
    if (res.headersSent || !Buffer.isBuffer(body) || body.length < MIN_BYTES || res.hasHeader("Content-Encoding") || !TEXT.test(String(res.getHeader("Content-Type")))) return end(...args);
    gzip(body, { level: constants.Z_BEST_SPEED }, (error, packed) => {
      if (error === null) res.setHeader("Content-Encoding", "gzip").setHeader("Content-Length", packed.length);
      end(error === null ? packed : body);
    });
    return res;
  }) as typeof res.end;
  next();
};
