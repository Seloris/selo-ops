# Technical debt

A flat list, no sections, priorities or metadata, new items appended at the bottom. Format: `- **<Short title> (<scope>):** <One sentence stating what is wrong or missing, not how to fix it>. See [<File>](<relative-path>).`

- **Flags never pruned (api, push):** The ids of flagged sessions gone from the export stay in the notify choice, and past 2,000 flags every save of the choice is refused. See [push.schema.ts](../api/src/features/push/push.schema.ts).
