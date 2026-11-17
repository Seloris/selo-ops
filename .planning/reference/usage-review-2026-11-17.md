# Usage review — 2026-11-17

Source: the read-only usage review of session `23c005b5-72e1-4e7b-a152-90c40427616c` (in French), covering 2026-11-11 to 2026-11-17, all projects Selo Ops sees (selo-ops, KOOKIZ, ariastore, webapp-factory). Plugin citations re-checked against `C:/WS/webapp-factory` on 2026-11-17. Reference note, not a spec.

## Scope and method

- 194 sessions, 173 of them on 16 and 17 November. selo-ops 157, ariastore 19, KOOKIZ 17, plus webapp-factory. 28 sessions before 11 November are left out.
- Tokens are recomputed from the transcripts (the main session plus `subagents/*.jsonl`, deduplicated by message), not from the export's `usage`.
- Not measured: cost in dollars, and a cross-check against billing. The browser-test share is an upper bound: it counts everything after the first browser call.

## Measurement caveats

- **The export over-counts subagents.** In `78e496c3`, 19 subagent runs stand for 12 real agents: the export says 606k output, the transcripts 155k. Over the period: export 10.2M output / 2,291M cache read, transcripts 7.6M / 1,639M (+34 % / +40 %). `/v1/stats` inherits the error. Cause in `ops.mjs`: see plugin recommendation 1.
- **The lane comes from the last run only.** 29 sessions labelled « libre » had started planners or implementers in an earlier run, and the person then went on (« ok », « go tout commit »). They hold 41 % of the output. The tables below reclassify them.
- In autonomous mode, « active » time means nothing: subagents run while the main session sits in `turn-ended`. Wall time of free sessions includes the person's wait.

## Per lane

Totals: 7.6M output · 1,639M cache read · 49M cache written. Models: Opus 5.5 for implementers, planners and reviewers; Haiku 5.5 for explorers and runners (the requested model is respected).

| Lane | n | of which children | wall med. | wall total | output med. | output total | % output | cache read total | % cache read | subagents (total / med.) | commits |
|---|---|---|---|---|---|---|---|---|---|---|---|
| pilot auto → blueprint+build | 23 | 11 | 26 min | 12.7 h | 89k | 2.1M | 28 % | 483M | 29 % | 103 / 4 | 108 |
| blueprint/build resumed in a free session | 14 | 2 | – | 4.8 h | 110k | 2.1M | 27 % | 488M | 30 % | 91 / 4.5 | 10 |
| pilot auto → fastlane | 12 | 5 | 12 min | 2.4 h | 37k | 652k | 9 % | 102M | 6 % | 51 / 3 | 13 |
| free with dev subagents | 7 | 0 | – | 3.4 h | 87k | 630k | 8 % | 165M | 10 % | 19 / 2 | 5 |
| free: question / ops / analysis | 30 | 4 | – | 2.3 h | 5k | 485k | 6 % | 84M | 5 % | 4 / 0 | 0 |
| fastlane resumed in a free session | 8 | 1 | – | 0.4 h | 55k | 440k | 6 % | 83M | 5 % | 29 / 3.5 | 8 |
| pilot interactive → build | 2 | 0 | 31 min | 1.0 h | 143k | 285k | 4 % | 65M | 4 % | 2 / 1 | 4 |
| « Vérificateur » worker (since removed) | 43 | 0 | 1 min | 1.2 h | 2k | 281k | 4 % | 39M (+3.0M written) | 2 % | 0 | 0 |
| pilot interactive → fastlane / blueprint | 4 | 0 | 14-19 min | 1.1 h | 44-83k | 256k | 3 % | 36M | 2 % | 7 | 5 |
| orchestrator | 9 | – | – | – | 7k | 72k | 1 % | 18M | 1 % | 0 | 0 |
| bug-monitor | 1 | 0 | – | – | 31k | 31k | 0.4 % | 8M | 0.5 % | 0 | 0 |
| landing (dedicated session) | 8 | 8 | 1 min | 0.2 h | 3k | 30k | 0.4 % | 6M | 0.3 % | 1 | 11 |
| fastlane direct | 1 | 0 | – | – | 5k | 5k | 0 % | 1M | 0 % | 0 | 0 |
| tests / pings / misc. | 32 | 2 | – | – | <1k | ~110k | 1 % | 11M | 1 % | 0 | 9 |

Direct `/fastlane` and `/blueprint` launches are almost nil (1 and 0): the person goes through autonomous pilot, nearly always from an orchestrator.

## Per step (output / cache read, share of the lane)

| Step | pilot auto → blueprint | pilot auto → fastlane |
|---|---|---|
| Lane choice (explorer, Haiku) | 5 % / 1 % | 12 % / 3 % |
| Blueprint (planner, autonomous grill included) | 13 % / 6 % | 3 % (switches) |
| Code stages (implementer) | 60 % / 80 % | 45 % / 60 % |
| … browser test (from the first browser call) | ≈27 % / 41 % of the implementer, ≈16 % / 33 % of the lane | ≈14 % / 16 % of the implementer |
| Review (reviewer, Opus) | 11 % / 4 % | 16 % / 6 % |
| Main orchestration | 4 % / 4 % | 11 % / 17 % |
| Spec merge (`spec-check --merge`) | 2 % / 1 % | – |
| Suites + commits | 1 % / 1 % | 3 % / 3 % |
| Landing | dedicated session: 3k med., 30k total | – |

In autonomous mode the build implementer runs twice: build, reviewer, then a fresh build with `--review` that reloads the whole context (plugin recommendation 3). 543 browser calls over the 23 blueprint sessions.

## Delivered size vs cost

Code lines exclude `.md`, tests and generated files (`openapi.json`, `schema.d.ts`, `drizzle/meta`, `*Designer.cs`).

| Lane | n | ≤ 230 code lines | output med. of these small changes | wall med. |
|---|---|---|---|---|
| pilot auto → blueprint | 23 | 12 | ≈71k | ≈22 min |
| pilot auto → fastlane | 12 | 12 (2 to 141 lines) | 37k | 12 min |

Blueprints that carried a simple change:
- `6ba245f8` worker-name: 10 code lines, 102 test, 55 doc, 50k.
- `9c2dc9b8` free-session-embed: 78 code lines, 130 doc, 69k.
- `778f75d3` session-name: 96 code lines plus 3,677 generated (`api/openapi.json` fully reformatted, 1,526/1,522).
- `7df61927` bug-monitor-clear: a fix sent through a blueprint, 126 lines, 106k, 31 min.
- `547fe272` (127 lines, 96k) · `f3484f59` admin-login, ariastore (160 lines, 37k) · `85d66328` (192 lines, 82k) · `a89086ba` (228 lines, 63k).

Spec and blueprint text often outweighs the code. On main, 49 of 176 commits of the period are blueprint / spec merged / changelog commits.

## Worktrees

- 21 worktrees stay on disk, all clean. Git calls them unmerged because landing squashes; all of them landed on main: 13 by a squash with the same slug (`ed8d147` bugs-screen, `3959e57` bug-feedback-monitor, `262a225` bug-monitor-clear, …), 6 by the same subject (orchestrator-relaunch → `ecca2d6`, reply-stop-state → `c56a3d6`, session-feedback → `5158959`, session-screen-tab, compact-session-list, bug-monitor-agent-flow), bug-monitor-count folded into `24ab7b4` with bug-french, session-window-mojibake → `dad1cbb`.
- They stay because the rules leave removal to the person or the desktop app (`rules.md:175`), and the desktop app does not do it.
- A remote named `main` (`refs/remotes/main/main`) makes `main` ambiguous: git warnings, and `branch: "heads/main"` in sessions.
- Merges of main into worktree branches add commits: `fc249d5`, `ee6e254` (« Merge branch 'refs/heads/main' into worktree-… »).

## Orchestrators and the bug monitor

- 9 orchestrators (8 selo-ops, 1 KOOKIZ), 30 children: 11 pilot→blueprint, 5 pilot→fastlane, 8 landings, 6 free.
- Grouped by theme: `c60e2b51` bug monitor (8 children, 24 runs), `035940cc` session detail (6), `5332aa0c` orchestrator / free (5), `5d88c49b` bugs (3), `da96cc00` KOOKIZ cpu-backend (3).
- Of 76 orchestrator runs, 48 (63 %) are event relays (« Selo Ops : du nouveau dans tes sessions enfants »), 28 are the person's prompts.
- Cost is low: 72k output in all orchestrators; the weight is in the children. The one bug-monitor session: 31k output.
- A follow-up becomes a new child: « Analyser le bug » `2b7105ec` (97k) is replaced hours later by `2c0e43ca` (59k) and `547fe272` (96k). Landing is a dedicated child too (8 times). `ecca2d6` (relaunch the existing child) starts to fix this.

## Top five waste sources

| # | Source | Measured cost | Evidence |
|---|---|---|---|
| 1 | Long free sessions reused for unrelated requests, ops or Selo Ops debugging, 150-210k context read per call | ≈3.8M output (≈50 %) on sessions labelled « libre », ≈1.2M of it ops/debug of Selo Ops | `ee89524c` 47 runs; `4c2a87db` 26 runs, 90k for 4 roadmap lines; `9528fc2e` 136k/32M for 2 spec lines; `d9ac6c72` 406k/104M for 19 lines; `ae073198` 226k (« écran blanc »); `df97cfe3` 164k (« reboot »); `2530b067` 87k (« redémarre l'API ») |
| 2 | Blueprint for small changes, from the « new BR = blueprint » rule | 12 of 23 blueprints ≤ 230 code lines; ≈2× the output and ≈2× the time of a fastlane of the same size | `6ba245f8`, `7df61927`, `9c2dc9b8`, `778f75d3`, `85d66328`, `a89086ba` |
| 3 | Two build passes plus a systematic browser test in autonomous blueprint | implementer 60 % output / 80 % cache; browser test ≈16 % / 33 % of the lane | `78e496c3` (12 subagents), `7df61927` (7 subagent files for 126 lines), `6b6290fc` (two builds, 92k and 86k) |
| 4 | Built then undone: decisions taken autonomously, with no grill nor mockup | workers 325k output + 43 worker sessions (281k output, 3M cache written) ≈ 8 % of the total, removed the same day; « Analyser le bug » → « Faire un retour » 252k | `08ede551`, `1f68cf48`, `12edc92c`, `6ba245f8`, then `8290be59` (remove-worker, `130fd8b`, migrations `0018/0019_drop_*`); `2b7105ec` → `2c0e43ca` + `547fe272` |
| 5 | Fixed costs per session: a lane-choice explorer on every request, dedicated landing sessions, merges of main into branches | explorer ≈179k output (5-12 % of lanes); 8 landings; 21 leftover worktrees | `explorer · lane …` in all 35 pilot sessions; landings `25cfcf90`, `bb7375c0`, `f68a876e`; `fc249d5`, `ee6e254` |

The review pays for itself: 18 `fix(...): review —` commits in 7 days. The reviewer stays on Opus.

## Recommendations for the selo plugin (C:/WS/webapp-factory)

Ranked by value. Paths are under `C:/WS/webapp-factory/plugins/`.

1. **Stop double-counting resumed subagents** (`selo-feed/scripts/ops.mjs`).
   - Session cited `openRun`/`runOf` l. 417-424, `SubagentStop` l. 624-628, `setUsage` l. 495-497: checked, but the cause sits elsewhere. `runOf` (`selo-feed/scripts/ops.mjs:424`) reuses a known `agentId`; the run that duplicates is opened by `SubagentStart`, unconditionally (`selo-feed/scripts/ops.mjs:923`). `SubagentStop` then reads the whole transcript (`:625-628`) and `applyRead` (`:502-507`) sets it on the newest run of that agent, while the older run keeps its earlier full snapshot.
   - Change: on `SubagentStart`, reuse the run of a known `agentId` (`runOf`) instead of `openRun`. Gain: export and `/v1/stats` correct (−25 to −29 % on output/cache read over the period), no Selo Ops change needed for the numbers.
2. **Size criterion for the lane** (`selo-flow/reference/rules.md:17-27` « Three lanes », `selo-flow/skills/pilot/SKILL.md:70-73`).
   - Checked: the table (`rules.md:21-22`) and pilot's lane choice (`pilot/SKILL.md:72-73`) send any new business rule to the blueprint lane, whatever its size.
   - Change: a new BR on one page, or a fix, goes fastlane with its spec delta; blueprint only for a new page or entity, several pages, or above ≈300 estimated lines. Gain: about half the blueprints of the period (12 of 23) at ≈half their output and time.
3. **One build implementer, continued, not restarted** (`selo-flow/skills/pilot/SKILL.md:100`, same pattern for fastlane at `:93`).
   - Checked: after `review needed`, pilot runs the build again with `--review {findings}` (`:100`), a fresh subagent that reloads everything and runs the browser test again; fastlane fixes go to « one more subagent » (`:93`). The mockup step already continues its subagent by SendMessage (`:42`), as the session said.
   - Change: send the findings to the same implementer by SendMessage, fresh subagent only as fallback. Gain: the second pass's context reload and repeated browser test (`6b6290fc`: 92k + 86k).
4. **Proportioned browser test** (`selo-flow/skills/build/SKILL.md:42` step 11, `selo-flow/skills/fastlane/SKILL.md:44` step 9).
   - Checked, partly outdated: both already skip it when no touched front has a port/url (`scripts/manifest.mjs:28`: « a front with a `port` is browser-tested »), so « nothing when the front is untouched » is already the rule.
   - Change: for a small UI change, one scenario plus a screenshot, and a cap on fix iterations; not repeated on the `--review` pass. Gain: part of the ≈16 % output / 33 % cache read of the blueprint lane.
5. **Skip the lane explorer when the lane is evident** (`selo-flow/skills/pilot/SKILL.md:70`).
   - Checked: the explorer runs on every free request with no lane forced.
   - Change: skip it when the request comes from an orchestrator that already explored, or is short and on one page; or have orchestrators pass `--fastlane` / `--blueprint` (the dev agent's BR-03 does). Gain: up to ≈179k output, 5-12 % of each lane.
6. **Grill or mockup before building a UX novelty** (`selo-flow/skills/pilot/SKILL.md:99`).
   - Partly wrong: the session says the grill is skipped in autonomous mode; in fact it runs in autonomous mode, every question taking its recommended answer, and is skipped only when the request carries its decisions (`:99`). `--until-blueprint` already exists (same line).
   - Change: for a new UX, pilot autonomous proposes `--until-blueprint` or `--mockup` instead of building at once. Gain: avoids built-then-undone work (≈8 % of the total for the workers alone).
7. **Remove the worktree after a successful squash** (`selo-flow/reference/rules.md:175`, landing step 4 at `:173`, « Where commits go » at `:149`).
   - Checked: « No skill removes a worktree or its branch: the person or the desktop app does ».
   - Change: landing step 4 removes the worktree and `git branch -D` its branch after the squash, or writes a « landed » signal to the export for Selo Ops to act on. Gain: no leftover worktrees (21 today), no false « unmerged ».

## Recommendations for Selo Ops

Ranked by value.

1. **Per-project « Agent dev »**, being built now (`.planning/blueprints/2026-11-17-dev-agent.md`): one orchestrator per project, kept for good, starting each subject as `pilot --worktree --autonomous` with the lane pre-forced and landing its children. Addresses waste 1 (long free sessions reused) and part of 5 (explorer, dedicated landings).
2. **Correct token counting** until plugin recommendation 1 ships: deduplicate subagent runs by `agentId` (keep the last snapshot), or read the transcripts. Until then, no decision on `/v1/stats` numbers.
3. **One lane per run, not per session**, in the stats and the list; flag long sessions (more than 5 runs, or more than 150k context per call) and offer « Nouvelle session sur ce sujet » or `/clear`.
4. **Ops actions in the UI**: restart the API or the web, relaunch, view logs (`2530b067`, `df97cfe3`, `0fe97932` paid Opus sessions for this).
5. **Worktree cleanup after landing**: detect the squash (slug or subject on main), then offer or run `git worktree remove` + `git branch -D` (the role `rules.md:175` gives the desktop app).
6. **Orchestrator**: follow-ups and landings sent by `reply` to the existing child (generalise `ecca2d6`), batched event relays (48 of 76 runs), the children's cumulative cost on the card.
7. **Stats page « cost per lane and step »** from the transcripts, with a « code lines per k tokens » indicator to spot heavy blueprints.
8. **Repository (the person)**: rename the remote `main` to `origin`.
