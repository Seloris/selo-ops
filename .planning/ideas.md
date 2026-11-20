# Ideas

The person's ideas for this project, not yet specified. Grouped by scope: one `## <scope>` section per component, feature or `app`, a new scope's section added at the bottom; in a section, new items appended at the bottom, no priorities or metadata. Format: `- {YYYY-MM-DD} — **<Short title>:** <The idea in a sentence or two, as the person put it>.`

## sessions-live

- 2026-10-22 — **Session token count:** See the number of tokens a session used.
- 2026-10-22 — **Session creation date and duration:** See when a session was created and its total duration.
- 2026-10-23 - **Session type** when a session started with "libre" status but it became a fastlane or autopilot, change the type
- 2026-10-23 - **Session step** when a session is doing a known type (like build or blueprint), show it (might need a selo-flow update)
- 2026-10-24 — **Notify when a session waits:** A browser notification when a session becomes « à traiter » (waiting for an answer, a permission or a commit), so the list need not be watched with many sessions in parallel.
- 2026-10-24 — **Archive sessions in bulk:** Archive every Job done session in one action (a button on the block, or a checkbox per row); maybe auto-archive after some hours in Job done.
- 2026-10-24 — **Session type inferred from its skill:** Infer a run's type from the skill it launched, else show « libre », since many runs carry no type today.
- 2026-11-16 — **Push on a blocked start:** A push notification to the phone when a launched session turns « Bloquée au démarrage ».
- 2026-11-20 — **Diagnose this session:** A « Diagnostiquer cette session » action on a session's row, instead of pasting its UUID into a free session to ask what it is or why it is tagged so.
- 2026-11-20 — **Long session alert:** Flag a session whose context passes about 150k tokens and offer a new session on the same subject.
- 2026-11-20 — **Cost per work on the card:** Show what a work cost on its session card, with a budget cap per session and an alert when it is passed.
- 2026-11-20 — **Slim the new session window:** Remove or shrink « Avancé »: review, try, grill, `--iterate` and `--until-blueprint` are almost never used, the real path being a dictation to the dev agent.
- 2026-11-20 — **Fewer doors to start work:** About ten entry points start work today (new session cards and chips, the multi-action input in three places, idea, to-do and bug launches, « Faire un retour », « Orchestrer la suite », « Ajouter une sous-session », « Action suivante »); keep the few that are used.
- 2026-11-20 — **Sessions list without archived ones:** The list returns the open sessions by default, the archived ones and each session's runs and trail loaded on demand (2.5 MB every 5 s today, 389 of 438 sessions archived).
- 2026-11-20 — **Split the sessions feature:** Split the sessions service, page and spec (68 KB, 70 KB, 80 KB) into list, detail, new session and agents, so that an agent need not read 20 to 40k tokens before touching it.
- 2026-11-20 — **Sessions page clock per row:** Move the one-second clock out of the page's root into the age labels and memoize the nested list, so that the whole page does not re-render every second.
- 2026-11-20 — **Incremental conversation refresh:** Read a conversation from its last offset at each refresh, not from its first anchor again.

## app

- 2026-10-22 — **Terminal mode:** A terminal mode in the application, so that sessions are driven from the terminal instead of from Claude Code, which would allow more features, such as creating sessions directly in the tool.
- 2026-10-24 — **Daily delivery journal:** A page listing what was delivered per day and per project: the commits of the JOB DONE footers and the FRs they touched.
- 2026-10-24 — **Usage across sessions:** Token usage summed per day, per project and per type of work (free, fastlane, build), to compare what each way of working costs.
- 2026-10-24 — **Start a session on a skill:** Buttons in the app that launch a prompt in a new session, to force a skill (fastlane, blueprint, autopilot…).
- 2026-10-27 — **Project slots on the project card:** See and set a project's slots from its project card.
- 2026-10-27 — **Start a slot on demand:** Start a slot by hand, on demand; each app exposes a file that runs the whole app, and if needed the web factory is updated to normalise it.
- 2026-10-27 — **Multiple design swap:** Swap between multiple designs.
- 2026-10-27 — **Search the specs:** A search across the specs.
- 2026-11-17 — **Ideas screen:** A screen to see the list of ideas and launch sessions that implement them.
- 2026-11-20 — **Ops verbs in the UI:** Buttons to land everything ready, clean the landed worktrees, restart the API and ask « on en est où ? », which cost Opus sessions today.
- 2026-11-20 — **Ask and diagnose lane:** A first-class way to ask a question or diagnose something with no skill, since 30 % of the sessions use no lane.
- 2026-11-20 — **One typed backlog:** Merge ideas, to-do items and bugs into one backlog with a type, the three lists having the same life cycle (noted, then handed to the dev agent).
- 2026-11-20 — **Stats per lane and step:** Cost per lane and per step from the transcripts, with code lines per k tokens, once the double count of resumed subagents is checked.
- 2026-11-20 — **Shared token for the API:** A shared token header on the API, the VPN being the only control today: any local process can launch a session in auto mode with any prompt.
- 2026-11-20 — **One refresh signal:** One poll or one server-sent « changed » signal instead of six to eight independent 5 s polls per page.
- 2026-11-20 — **One project id:** One identifier for a project (git common dir or slug, not both) and one shared file for the path helpers copied in three or four files.
- 2026-11-20 — **Durable agent state:** Keep the reply guard, the auto-archive marks and the agents' state out of process memory and bare read-modify-write blobs, a restart losing them today.

## selo

- 2026-10-24 — **Mockup first:** Handle changes through a mockup first, iterated and approved before any code, maybe as its own skill.
- 2026-10-24 — **Iterative lane:** A lane in iterative mode that does not commit at each change, and commits only at the end, once this particular flow is validated.
- 2026-11-16 — **Destructive tester mode:** A tester agent that tries to make the application break.
- 2026-11-16 — **Megapilot mode:** Given a goal, it goes on its own all the way, from A to Z.
- 2026-11-20 — **Changelog out of worktrees:** A work's changelog entry stays in its landing entry and the landing session writes it, `changelog.md` being the conflicted file in 45 of 69 conflicts.
- 2026-11-20 — **No version question:** Drop « mineur ou majeur ? » and take the minor: asked 21 times, never answered « majeur ».
- 2026-11-20 — **Full suite once in fastlane:** Targeted tests while the fastlane iterates and one full suite at its end, through the Haiku runner with its output cut.
- 2026-11-20 — **Plain git in skill prompts:** No `cd {worktree} && git` nor `git -C` in the skills' and subagents' prompts: the worktree guard rejected 316 such calls.
- 2026-11-20 — **Right subagent model from the skills:** The skills pass the model the agent-model hook expects, 57 subagent launches having failed on it.
- 2026-11-20 — **Honest model setting:** Drop `SELO_MODELS=lean` or make it real: with the implementer on Opus it changes nothing.
- 2026-11-20 — **Routing hint only on typed prompts:** Do not inject the routing hint on prompts the app generates (landings, bug monitor, tests): 1,149 injections for 44 pilot calls.
- 2026-11-20 — **Split the rules file:** Split `reference/rules.md` (52 KB) into a core and on-demand parts (landing, single commit, specs), each skill naming the sections it needs.
- 2026-11-20 — **One tail run in pilot:** Review fixes, the browser test and the spec merge of an autonomous blueprint in one subagent instead of three fresh ones.
- 2026-11-20 — **Review before commit:** In the autonomous fastlane, review before the commit, so that no `fix: review` commit nor second squash follows.
- 2026-11-20 — **Trivial lane:** Under about 20 lines with no change of behaviour: a direct edit, a targeted test, one commit, no explorer, reviewer nor browser test.
- 2026-11-20 — **Skip the lane explorer:** No lane-choice explorer when the request names one page or is a fix.
- 2026-11-20 — **Shorter skill descriptions:** About 300 characters per skill description, the ten of them weighing 9.7 KB in every session.
- 2026-11-20 — **One source per rule:** Commits, the `Spec:` line, the done footer and the hard rules written once, not in the rules, the root `CLAUDE.md`, `CONTRIBUTING.md` and the hook; the changelog heading (date or version) settled in one place.
- 2026-11-20 — **Footer owns the last line:** Settle which layer writes a turn's last lines (ponytail, the done footer, Caveman), the footer winning since Selo Ops reads it.
- 2026-11-20 — **Versioning override upstream:** Move the project's Versioning override into the plugin before `setup update`, which would overwrite it in `planning.md` and the `specs` block.
- 2026-11-20 — **Open question guard:** An autonomous pilot stops at the blueprint, or answers in a free session, when the request says « propose une solution ».
- 2026-11-20 — **Lane follows the size:** Pilot moves a fastlane past 300 lines to a blueprint and refuses the blueprint lane under about 100, a fifth of the works being in the wrong lane each way.
- 2026-11-20 — **Prune the export:** Remove from the export the project files whose worktree is gone (68 of 96) and stop copying done blueprints into every project file.
- 2026-11-20 — **Ponytail off the subagents:** Keep ponytail out of the runner and reviewer subagents, whose report formats it fights.

## api

- 2026-11-20 — **Cached export reads:** Cache the export's parsed files by name, mtime and size, the 45 MB being read and parsed again, synchronously, several times per request and per 5 s tick.
- 2026-11-20 — **Typecheck the tests:** Add a typecheck of `api/test` to the lint command: 60 TypeScript errors sit there unseen.
- 2026-11-20 — **Shorter api CLAUDE.md:** Move the 20 KB of per-feature notes of « Local run » to the domain sheets or a reference file.
- 2026-11-20 — **Remove the bug send path:** Remove the unused send of a bug to the monitor, its route and its queue.

## bug-monitor

- 2026-11-20 — **Cheaper bug monitor:** Events in batches, a small model, a fresh context per batch and a budget cap, or switch it off: 15 % of the spend for 14 commits.

## dev-agent

- 2026-11-20 — **Cap on parallel devs:** A cap of three or four dev children at once, beside the merge queue, a quarter of the landings conflicting at five in parallel.
- 2026-11-20 — **One agent kind:** Keep the dev agent and drop the generic orchestrator, both doing the same job.

## workbench

- 2026-11-20 — **One way to merge:** One path to land a work instead of four (« Merger », « Lancer le merge », the auto mode, the dev agent's question).
- 2026-11-20 — **What it touches in the input:** A page and domain picker in the multi-action input, so that the page is attached to the request without naming it.
- 2026-11-20 — **Worktree cleanup:** Remove the worktrees already landed that stay on disk (19 today).

