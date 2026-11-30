import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { notificationParamsSchema, notifyChoiceSchema, pushDeviceSchema } from "./push.schema.js";
import type { PushService } from "./push.service.js";

const registration = { body: pushDeviceSchema };
const choice = { body: notifyChoiceSchema };
const notification = { params: notificationParamsSchema };

// Public, like the whole application (see app.ts).
export function pushRoutes({ push }: { push: PushService }): Router {
  const router = Router();
  router.get("/v1/push/key", async (_req, res) => {
    res.json(await push.publicKey());
  });
  router.post("/v1/push/devices", validate(registration), async (_req, res) => {
    await push.register(inputOf<typeof registration>(res).body);
    res.status(204).end();
  });
  router.get("/v1/notify", async (_req, res) => {
    res.json(await push.readChoice());
  });
  router.put("/v1/notify", validate(choice), async (_req, res) => {
    res.json(await push.saveChoice(inputOf<typeof choice>(res).body));
  });
  router.get("/v1/notifications", async (_req, res) => {
    res.json(await push.listNotifications());
  });
  router.post("/v1/notifications/read", async (_req, res) => {
    await push.markAllRead();
    res.status(204).end();
  });
  router.post("/v1/notifications/:id/read", validate(notification), async (_req, res) => {
    await push.markRead(inputOf<typeof notification>(res).params.id);
    res.status(204).end();
  });
  return router;
}
