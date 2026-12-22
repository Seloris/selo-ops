minor: an effort per role, and one for a review (Selo Ops #300)

The person sets which model each role runs on, never how hard it thinks: a planner worth a high effort and a runner that needs none ran on the same level, the session's. The effort is now a setting per role, as the model is.

- **`SELO_EFFORT_{ROLE}`** (`low`, `medium`, `high`, `xhigh`, `max`), resolved into the manifest's `efforts` beside `models`: `null` when unset, in both presets, so nothing changes until the person chooses; an unknown level is `null` with a warning. Every rule or skill that passes a role's model passes its effort when set (`rules.md`, **Subagents**).
- **The model hook** (`agent-model.mjs`) guards the effort as it does the model: `reviewer` and `runner` always, `Explore` and `Plan` when the call names none, no check for a role with none set; one denial names all that is expected.
- **` --effort {level}`**, right after ` --model {model}`, on `review`, `fastlane`, `build` and `pilot`, for that work's reviews only, passed to the reviewer with the line `Effort override: {level} (asked by the person)`.
- Needs Claude Code 2.1.292 (the Agent tool's `effort`) once an effort is set; `CLAUDE_CODE_EFFORT_LEVEL` wins over every level (`docs/manifest.md`, "Efforts").

Version {version}.
