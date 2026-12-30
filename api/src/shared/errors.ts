import type { ErrorRequestHandler } from "express";
import { z } from "zod";

// One OpenAPI component for every feature's error responses.
export const problemDetailsSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string().optional(),
    code: z.string().optional(),
    errors: z.record(z.string(), z.array(z.string())).optional(),
    // `session` BR-68: a quota_near refusal's window, its used share in percent and when it resets (an RFC 9457 extension).
    quota: z.object({ window: z.enum(["fiveHour", "sevenDay"]), utilization: z.number(), resetsAt: z.string().nullable() }).optional(),
    // `servers` FR-09: a port_held refusal's port and the program listening on it (an RFC 9457 extension).
    held: z.object({ port: z.number().int(), program: z.string().nullable(), pid: z.number().int().nullable() }).optional(),
    // `server` BR-08: a fixed_ports_held refusal's checkout holding the ports, by branch, and its components (an RFC 9457 extension).
    heldBy: z.object({ branch: z.string().nullable(), components: z.array(z.string()) }).optional(),
    // `server` BR-14: an instance_confirmation refusal's programs « Lancé ailleurs », each to confirm with its pid (an RFC 9457 extension).
    programs: z.array(z.object({ name: z.string(), port: z.number().int(), pid: z.number().int(), program: z.string().nullable(), folder: z.string() })).optional(),
    // `project` BR-67: what git lacks in a folder just initialised, on a prerequisites_missing refusal (an RFC 9457 extension).
    git: z.object({ isFound: z.boolean(), hasName: z.boolean(), hasEmail: z.boolean() }).optional(),
    // `project` BR-65: a folder_not_trusted refusal's folder, its id the one the trust step takes (an RFC 9457 extension).
    untrusted: z.object({ id: z.string(), root: z.string() }).optional(),
    // `workbench` FR-80: a checkout_dirty or worktree_not_freed refusal's files not committed (an RFC 9457 extension).
    files: z.array(z.object({ file: z.string(), change: z.enum(["modified", "new", "deleted"]) })).optional(),
    // `workbench` FR-88: the last lines the remote, the pre-push hook or git said of a refused push, credentials removed (an RFC 9457 extension).
    pushOutput: z.array(z.string()).optional(),
  })
  .meta({ id: "ProblemDetails" });

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errors?: ProblemDetails["errors"],
  ) {
    super(message);
    this.name = new.target.name;
  }

  toProblemDetails(): ProblemDetails {
    return {
      type: `urn:problem:${this.code}`,
      title: this.name,
      status: this.status,
      detail: this.message,
      code: this.code,
      ...(this.errors === undefined ? {} : { errors: this.errors }),
    };
  }
}

export class ValidationError extends AppError {
  constructor(errors: NonNullable<ProblemDetails["errors"]>) {
    super(400, "validation_failed", "The request is invalid", errors);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden") {
    super(403, "forbidden", message);
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string, id: string | number) {
    super(404, "not_found", `${entity} ${id} does not exist`);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(409, code, message);
  }
}

export class BusinessRuleError extends AppError {
  constructor(code: string, message: string) {
    super(422, code, message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express needs the 4-argument signature
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const problem: ProblemDetails =
    err instanceof AppError
      ? err.toProblemDetails()
      : isMalformedJson(err)
        ? new ValidationError({ body: ["The body is not valid JSON"] }).toProblemDetails()
        : isNotUtf8(err)
          ? new ValidationError({ body: ["The body is not valid UTF-8"] }).toProblemDetails()
          : isTooLarge(err)
            ? new AppError(413, "payload_too_large", "The body is too large").toProblemDetails()
            : { type: "about:blank", title: "Internal Server Error", status: 500 };
  if (problem.status === 500) console.error(err);
  res.status(problem.status).type("application/problem+json").json(problem);
};

// express.json() rejects a body that does not parse with this type: the client's fault, not a 500.
function isMalformedJson(err: unknown): boolean {
  return typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed";
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

// express.json()'s `verify`: a body in another encoding (curl's arguments arrive in Windows' codepage) would decode
// each accented byte to U+FFFD and reach a session's prompt as « � »; refused instead, never guessed.
export function rejectInvalidUtf8(_req: unknown, _res: unknown, body: Buffer, encoding: string): void {
  if (encoding === "utf-8") utf8.decode(body);
}

// body-parser tags whatever `verify` throws with this type, and a 403: here, only the UTF-8 check throws.
function isNotUtf8(err: unknown): boolean {
  return typeof err === "object" && err !== null && "type" in err && err.type === "entity.verify.failed";
}

// A body parser's limit (a dictation's 25 MB): the client's fault, not a 500.
function isTooLarge(err: unknown): boolean {
  return typeof err === "object" && err !== null && "type" in err && err.type === "entity.too.large";
}
