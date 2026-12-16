import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { ticketBatchSchema, ticketInputSchema, ticketsQuerySchema, ticketLaunchSchema, ticketParamsSchema, ticketPatchSchema, ticketSuggestBodySchema } from "./tickets.schema.js";
import type { TicketService } from "./tickets.service.js";

const project = { params: projectParamsSchema };
const read = { params: projectParamsSchema, query: ticketsQuerySchema };
const create = { params: projectParamsSchema, body: ticketInputSchema };
const batch = { params: projectParamsSchema, body: ticketBatchSchema };
const suggest = { params: projectParamsSchema, body: ticketSuggestBodySchema };
const ticket = { params: ticketParamsSchema };
const launch = { params: ticketParamsSchema, body: ticketLaunchSchema };
const patch = { params: ticketParamsSchema, body: ticketPatchSchema };

// Public, like the whole application (see app.ts).
export function ticketsRoutes({ tickets }: { tickets: TicketService }): Router {
  const router = Router();
  router.get("/v1/projects/:id/tickets", validate(read), async (_req, res) => {
    const { params, query } = inputOf<typeof read>(res);
    res.json(await tickets.list(params.id, query.status ?? "open"));
  });
  router.post("/v1/projects/:id/tickets/archive-delivered", validate(project), (_req, res) => {
    res.json(tickets.archiveDelivered(inputOf<typeof project>(res).params.id));
  });
  router.post("/v1/projects/:id/tickets", validate(create), (_req, res) => {
    const { params, body } = inputOf<typeof create>(res);
    res.status(201).json(tickets.create(params.id, body));
  });
  router.post("/v1/projects/:id/tickets/batch", validate(batch), (_req, res) => {
    const { params, body } = inputOf<typeof batch>(res);
    res.status(201).json({ tickets: tickets.createMany(params.id, body.tickets) });
  });
  router.post("/v1/projects/:id/tickets/suggest", validate(suggest), async (_req, res) => {
    const { params, body } = inputOf<typeof suggest>(res);
    res.json(await tickets.suggest(params.id, body.text, body.attachments));
  });
  router.patch("/v1/projects/:id/tickets/:ticketId", validate(patch), async (_req, res) => {
    const { params, body } = inputOf<typeof patch>(res);
    res.json(await tickets.update(params.id, params.ticketId, body));
  });
  router.delete("/v1/projects/:id/tickets/:ticketId", validate(ticket), (_req, res) => {
    const { params } = inputOf<typeof ticket>(res);
    tickets.remove(params.id, params.ticketId);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/tickets/:ticketId/launch", validate(launch), async (_req, res) => {
    const { params, body } = inputOf<typeof launch>(res);
    res.json((await tickets.launch(params.id, params.ticketId, body?.launch, body?.mode)).ticket);
  });
  router.post("/v1/projects/:id/tickets/:ticketId/research", validate(ticket), async (_req, res) => {
    const { params } = inputOf<typeof ticket>(res);
    res.json(await tickets.research(params.id, params.ticketId));
  });
  return router;
}
