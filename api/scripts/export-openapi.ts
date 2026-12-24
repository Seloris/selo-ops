import { writeFileSync } from "node:fs";
import "../src/features/bugs/bugs.schema.js";
import "../src/features/builds/builds.schema.js";
import "../src/features/dictation/dictation.schema.js";
import "../src/features/health/health.schema.js";
import "../src/features/launches/launches.schema.js";
import "../src/features/life/life.schema.js";
import "../src/features/prerequisites/prerequisites.schema.js";
import "../src/features/projects/projects.schema.js";
import "../src/features/push/push.schema.js";
import "../src/features/qa/qa.schema.js";
import "../src/features/question-sheets/question-sheets.discussions.schema.js";
import "../src/features/question-sheets/question-sheets.schema.js";
import "../src/features/questions/questions.schema.js";
import "../src/features/remote/remote.schema.js";
import "../src/features/plugin-versions/plugin-versions.schema.js";
import "../src/features/servers/servers.schema.js";
import "../src/features/sessions/sessions.schema.js";
import "../src/features/settings/settings.schema.js";
import "../src/features/stats/stats.schema.js";
import "../src/features/tickets/tickets.schema.js";
import "../src/features/todos/todos.schema.js";
import "../src/features/trust/trust.schema.js";
import "../src/features/usage/usage.schema.js";
// Last: it imports other features' schemas, whose routes keep their place in the document.
import "../src/features/agent-tools/agent-tools.schema.js";
import "../src/features/apps/apps.schema.js";
import { buildOpenApiDocument } from "../src/shared/openapi.js";

const target = process.argv[2];
if (target === undefined) {
  console.error("usage: tsx scripts/export-openapi.ts {file}");
  process.exit(1);
}
const document = buildOpenApiDocument({ title: "api", version: "0.0.0" });
writeFileSync(target, JSON.stringify(document, null, 2) + "\n");
console.log(`wrote ${target}`);
