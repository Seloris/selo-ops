# Instance queue: a browser test waits for the only instance of the app, or for the person to hand it over

Pages: `sessions-live`, `workbench`, `servers` · Domain: `server`, `project`, `session` · Components: `selo-flow` (the plugin, `plugins/`), `api`, `web`

On a project that runs one instance of its app at a time (Kookiz), a session's browser test waits its turn, or takes the instance once the person says so. Ticket #316.

## Today, read in the code
- **The plugin** knows the single instance as `fixed_ports: true` (Kookiz's `selo.yaml` says it): slot 0 in every checkout. `run.mjs` refuses at once, exit 3, « The fixed ports are held by the run of {folder} », while another checkout has a live run; its `--wait` serves a slot's demo alone, never the fixed ports, and Kookiz has no demo. An app started outside selo is an error instead (« Port … is taken », exit 1), and a branch under test whose app is stopped holds nothing.
- **`try`** then stops and names the folder: the lane goes on with its browser test not run. No place kept, no order, nothing in Selo Ops.
- **« File de test »** moves the main checkout and starts no server (`project` BR-58): the person starts the app, in « Serveurs » or outside selo. « Serveurs » refuses a start while another checkout's servers run (`fixed_ports_held`), knowing no browser test.
- **To build on**, no second mechanism: the run registry and its lock (`docs/runs.md`); a session resumed once by Selo Ops after a quota stop (`session` BR-116); a turn ended on something only the person can settle (`session` BR-97); routes only a page of Selo Ops may call (`requireOrigin`).

## Spec delta
- server ~ BR-02 — « … and only on the person's click or a « Garder lancé » they set (BR-06), … » → « … and only on the person's click, that of an instance lent included, whose servers it starts again (BR-14), or a « Garder lancé » they set (BR-06), … »
- server ~ BR-08 — « … and no other checkout of the project starts until they are freed there. » → « … and no other checkout of the project starts until they are freed there, nor any checkout, « Garder lancé » included, while the instance is another's (BR-12). »
- server + BR-12 — A project whose selo.yaml says `fixed_ports: true` has one instance of its app for all its checkouts together, taken by the session whose turn it is to run its browser test (BR-13), else by an app running on those ports from another checkout than the branch under test, else by that branch in its main checkout, its app running or not (`project` BR-78), or by an app running on those ports there or outside selo; a session tests on the app its own checkout already runs unless another session is testing there; a project whose checkouts each have their slot has no such instance and never waits.
- server + BR-13 — A session whose browser test finds the instance taken neither fails nor skips it: it takes a place, in order of arrival, and once the instance is free the first place whose session can start gets it, one at a time, kept for that session until its test ends; a later test of the same work takes a new place.
- server + BR-14 — « Tu peux prendre la main », the person's click in Selo Ops alone, gives a waiting session the instance at once: Selo Ops stops the app that holds it (one « Lancé ailleurs » confirmed as BR-05 says, a program it cannot place in the project named and left running, nothing given), the session tests from its own checkout, then the servers stopped are started again where they ran, before any other place; a browser test under way is never cut, the click then making that session the next one; no agent, tool nor ` --questions none` gives this agreement, nor stops the app of a branch under test without it.
- server + BR-15 — A session stopped, archived, closed, crashed, stopped by the usage limit during its test, or whose work ends without it keeps neither the instance, the servers its test started being stopped, nor its place; a restart of Selo Ops loses no place and gives no turn twice.
- server + BR-16 — With no Selo Ops running, or for a session it cannot resume (open in a terminal or the desktop app), the session waits for nothing: it says who holds the instance and asks the person, whose answer in the session is then the agreement of BR-14; under ` --questions none` its report says that the browser test was not run, and who held the instance.
- project ~ BR-58 — « … Selo Ops starts and restarts no server for it. » → « … Selo Ops starts no server for it, and restarts only those it stopped to lend the instance (`server` BR-14). »
- project + BR-78 — On a project with one instance (`server` BR-12), « Tester » takes a place like a browser test: the checkout goes on the branch and is updated at once, but while a session tests or waits before it the branch is « En attente de l'instance » and its app is not started; lent (`server` BR-14), the instance leaves the checkout on the branch and its test as it stood, taken up again once given back; waiting or lent, the branch is never validated nor its pass counted, « Validé » waiting; a branch that leaves its test leaves its place.
- session ~ BR-04 — « … « Code à relire » (BR-97) or « Arrêtée »; … » → « … « Code à relire » (BR-97), « En attente de l'instance » while the person alone can free it (BR-118) or « Arrêtée »; … »
- session ~ BR-10 — « … nor the person's word on its guided review (BR-97, BR-111): … » → « … nor the person's word on its guided review (BR-97, BR-111), nor the one giving it its turn on the instance (BR-118): … »
- session ~ BR-28 — « … or to make a session the usage limit stopped go on (BR-116), … » → « … or to make a session the usage limit stopped go on (BR-116), or to give a session its turn on the instance (BR-118), … »
- session + BR-118 — A session that waits for its project's instance (`server` BR-13) ends its turn on that wait and reads « En attente de l'instance », then goes on by itself: its turn come, Selo Ops resumes it with one message, once per turn, while the quota (BR-68) and « Lancer les sessions en CLI » allow it, a session that cannot start being passed over, its place kept; behind a browser test or another place it counts as at work, as BR-116 says; behind a branch under test or an app the person runs, it counts as « Attend ta réponse », as BR-97 says, raising no event to its orchestrator; a reply sent meanwhile leaves its place.
- sessions-live + FR-256 — A session waiting for the instance (`session` BR-118) reads « En attente de l'instance » on its row, its card and its detail, with who holds it (« #{n} {branche} en test », « test navigateur de {session} », « l'app de {branche} » or « un programme lancé hors de selo ») and, from the second place on, « {n}e dans la file ».
- sessions-live + FR-257 — Its dock leads with « L'instance de {projet} est prise par {qui} depuis {durée} » and « Tu peux prendre la main », with « Son app s'arrête, puis redémarre une fois le test fini. », or, behind a browser test, « Passer en premier » alone; an app « Lancé ailleurs » asks first, as `servers` FR-07 does; a refusal shows its reason under the button, nothing stopped.
- workbench ~ FR-78 — « … « À retester », « Merging… », « Merge échoué »), … each disabled with its reason on hover while an agent works; … » → « … « À retester », « En attente de l'instance », « Instance prêtée à {session} », « Merging… », « Merge échoué »), … each disabled with its reason on hover while an agent works, « Validé » also while the instance is waited for or lent (`project` BR-78); … »
- workbench + FR-85 — Under the branch taken, « File de test » lists the sessions of the project that wait for the instance, in order, each with its rank, « #{n} », its title, since when, « Voir la session » and the button of `sessions-live` FR-257; an app that did not start again after a loan says « L'app n'a pas redémarré : {raison} » with « Voir les serveurs ».
- servers ~ FR-08 — « … Arrête-les là, puis démarre ici. », with no start (`server` BR-08); … » → « … Arrête-les là, puis démarre ici. », with no start (`server` BR-08); one kept from starting by a browser test's turn (`server` BR-12) reads « L'instance est à {session} pour son test navigateur. », with no start; … »

## Business decisions
- What takes the instance, beside a ticket under test and a browser test → any app the person runs on those ports, started from their IDE included (a test cannot start beside it).
- « Tu peux prendre la main » during another session's browser test → that test ends first, the session goes next (cutting it would lose both).
- Giving back → Selo Ops starts again the servers it stopped, the one exception to « starts no server » for a test; « Validé » waits while the instance is lent or waited for.
- Who is told → a wait only the person can end asks them like a question (« à traiter », notification); behind another browser test, it shows and stays silent.
- Where the agreement is given → the button alone while Selo Ops runs, a waiting session told « ok » in its thread pointing to it; the thread is where it is given when Selo Ops is absent.

## Technical defaults
- How a session waits → its turn ends, no command left running: no time limit, no token, and Selo Ops resumes it as after a quota stop. A background `--wait` would die with the process, which every reply stops.
- Who asks → the session that leads the work, before it starts the `tester`, never the `tester`. Free: the test starts beside the review and the suites, as today. Taken: those two run, the turn ends on a `Status:` line without the footer; resumed, it tests, then makes its fix run. A `try` typed alone does the same.
- Where it is kept → one record beside the slots, under their lock, in `docs/runs.md` (fields added only): the holder, a loan with the servers to start again, the places. The plugin alone writes it, Selo Ops through the plugin's commands; the read of the holder and the claim are one locked step.
- A turn → kept from the moment it is given, before any server runs; given back by the test's own stop, by the lead once its `tester` reported, and by Selo Ops once the session's turn ended. A resume that shows no new run within 2 minutes passes the turn on, the place kept.
- « Tester » → `landing.mjs test` takes the place once the update is done, `untest` leaves it; it is void as soon as the main checkout is on another branch. A branch already under test with no record holds the instance.
- The correction of a tested branch → its session tests in the main checkout under that branch's own turn, or takes a place while the instance is lent.
- Is Selo Ops there → one read at `SELO_OPS_URL`, tried for 30 s as the tools' proxy does: can it resume this session. An older Selo Ops, no answer or a no: BR-16. Without Selo Ops, places nobody can call are ignored, and a holder is dead once no live Claude process has its session id.
- The agreement's guards → the route takes a page's `Origin` only, as the folder trust; the plugin's command refuses inside a Claude session, as does `run.mjs --stop` on a tested branch's servers the session did not start, but for the person's answer when no Selo Ops responds. No agent tool shows it. Limit: an agent with a shell can still kill a process by hand, which the rules forbid.
- Which Selo Ops gives turns → the base checkout's alone, as for landings and freed worktrees.
- « Garder lancé » and « Relancer sur changement » → suspended on the lent servers until they are given back.
- Fixed ports forced in Selo Ops only → no queue: the plugin reads `selo.yaml` alone.
- The project's one database → shared as today: a lent instance runs the other branch's migrations on it, and nothing warns of it here.
- `/selo-flow:run` → takes no place: refused as today, naming who holds the instance.
- Releases → `plugins/selo-flow/changelog.d/instance-queue.md` (`minor`); below that version Selo Ops shows no wait.

### Decided during build
- Where the queue lives → `scripts/instance.mjs`, its record `selo/instance.json` (`docs/runs.md`); the process helpers of `run.mjs` moved to `scripts/processes.mjs` so both use them.
- The read of Selo Ops → `GET /v1/instance-queue?session={id}` → `{ canResume }`, asked only when somebody holds the instance or waits; a 404 reads as no Selo Ops.
- The person's yes in the session → `instance.mjs lend --agreed`, also when a Selo Ops answers but cannot resume this session (BR-16), not only when none responds; the plugin then starts the stopped app again itself.
- A branch that leaves its test while lent → its loan is dropped, its servers not started again (they would run another branch's code).
- A program outside selo on the ports, started from the session's own checkout included → holds the instance: the plugin cannot place it; only Selo Ops, naming its pid and port, has it stopped.
- `run.mjs --stop` by a session on the tested branch's app it did not start → exit 3, no flag to force it: `lend --agreed` is the way.
- « Tester » whose update stops on a conflict → takes its place once concluded, as decided; until then the branch reads as holding the instance.
- Who may run `lend` (stage 1 allowed every `instance.mjs` command) → the settings template allows `status`, `claim` and `release` alone and puts `lend` under `permissions.ask`, which prompts in auto mode too; the rules add: only on the person's own answer in the session, never a subagent's nor ` --questions none`'s. Limit: a session's environment changed by hand is stopped by the rules alone.
- Where the turn's rules live → `rules-run.md`, « The one instance », the skills pointing to it; `context.mjs` says `one instance of the app` on such a project.
- A message of the person while the session waits → answered, then `claim` again before the turn ends (its place was left, BR-118): it goes last.
- The instance not given, no Selo Ops there → `- [-] Browser test: not run (instance held by {holder})` in Progress.
- A guided review whose last browser test waits → no mark, the `Status:` line alone.
- Who is asked when several sessions wait behind a branch under test → the first place alone; the others wait behind another place, silent, though each shows who holds the instance (the letter of `session` BR-118).
- A program outside selo → known only once Selo Ops looked at the ports, 5 s at most after the place is taken; until then the wait counts as at work.
- Events of a waiting orchestrator (`session` BR-42) → kept until its turn: sent, they would cost it its place.
- A session the usage limit stopped while it only waits → its place kept, passed over until it goes on; one that holds the turn loses it.
- A branch whose place comes first → Selo Ops gives it its turn already in stage 3 (`give --branch`), nothing started.
- A turn whose message cannot go (quota, CLI off, a failed resume) → passed on at once, that session held off one minute so that the next place is served.
- `canResume` → no for an agent switched off, and for a session open in a terminal or the desktop app; yes while the quota holds.
- The click while no message can go (quota, CLI off, a session that takes none) → refused with its reason, nothing stopped; behind a browser test it still puts the session first.
- A program « Lancé ailleurs » in another checkout than the one that holds the instance → named and refused like one Selo Ops cannot place: a loan starts its servers again in one place.
- A pass of « File de test » while the branch waits or its instance is lent → due (`is_pass_due`, a migration), counted once the branch has the instance, so that a first test never begun leaves no migration reminder when abandoned.
- « Signaler un problème » and « Abandonner » while waiting or lent → allowed; « Validé » alone waits.
- « Serveurs » during a browser test → every start, restart and take-over of the project refused before anything stops, the testing session's own checkout included; its services still start.
- A server « Garder lancé » kept out by the instance → no failure counted, a restart due after a reboot done once the instance is free.
- An app that did not start again → its reason kept across a restart of Selo Ops, shown until the app runs or the branch's next step; the queue goes on; for an app with no branch under test, the log alone.
- A loan a session gave itself whose restart never came → ended by Selo Ops after 2 minutes, so that the queue is never blocked.
- The demo → `lend` faked, the rest of the queue the plugin's own: its servers' records bear the demo's own pid, which the plugin would kill.
- « Passer en premier » for the session already first behind a browser test → shown disabled, « Elle passe déjà juste après ce test » (a click would change nothing).
- « Répondre » of a session that waits → folded to its line, as under « Action suivante » (a reply costs the session its place).
- A waiting session's tone → amber when the person alone can free the instance, else neutral, as a quota wait; the branch under test, waiting or lent, neutral too.
- A branch corrected or updated while its instance is lent or waited for → keeps « Correction en cours » or « Mise à jour », the instance's state in a second tag.
- The app of another checkout running while a branch is taken by « Tester » → it holds the instance until it is stopped, and a loan starts it again where it ran; the branch still takes no place behind it, the person's own app being no obstacle to their test (`project` BR-78).
- A stop, a restart or a take-over asked without a page's `Origin`, in « Serveurs » as in « Mes apps » → refused whatever the target: no agent tool uses them, and one could stop the app of a branch under test.
- `untest` by a session → refused while the branch's app runs and that session did not start it, as `run.mjs --stop`.
- A session whose turn on the instance is over but dead before the export saw it again → freed 2 minutes after it took the turn, once no live Claude process has it.
- A turn ended with a command still running in the background → the instance kept while its Claude process lives, unless the work is done, commits or asks something.
- A recorded pid another process took since → recorded as gone, never killed; one the system cannot tell → not killed, said as refused.
- The sessions waiting → not counted in « File de test »'s count, which stays its branches'.
- « Mes apps » → words the same refusals as « Serveurs » (the instance in a test, a branch whose app is stopped).

## Stages
1. selo-flow — `feat(instance-queue): selo-flow — one instance, its turns and its queue in the run registry`
   - Open: `plugins/selo-flow/scripts/run.mjs`, `plugins/selo-flow/scripts/slots.mjs`, `plugins/selo-flow/scripts/landing.mjs`, `plugins/selo-flow/scripts/worktree-unlock.mjs`, `plugins/selo-flow/docs/runs.md`. Follow: `plugins/selo-flow/tests/registry.test.mjs`.
2. selo-flow — `feat(instance-queue): selo-flow — the browser test waits its turn in try, fastlane, build and pilot`
   - Open: `plugins/selo-flow/reference/rules-run.md`, `plugins/selo-flow/reference/rules-orchestrator.md`, `plugins/selo-flow/reference/rules-under-test.md`, `plugins/selo-flow/skills/try/SKILL.md`, `plugins/selo-flow/skills/build/end.md`, `plugins/selo-flow/skills/fastlane/SKILL.md`. Follow: `plugins/selo-flow/reference/rules-guided-review.md`.
3. api — `feat(instance-queue): api — the sessions that wait, their turn given, a dead one's freed`
   - Open: `api/src/features/projects/projects.landingtool.ts`, `api/src/features/projects/projects.slots.ts`, `api/src/features/sessions/sessions.queue.ts`, `api/src/features/sessions/sessions.service.ts`, `api/src/features/sessions/sessions.attention.ts`, `api/src/app.ts`. Follow: `api/src/features/sessions/sessions.quotawait.ts`.
4. api — `feat(instance-queue): api — the instance handed over and given back, « File de test » in the queue`
   - Open: `api/src/features/servers/servers.service.ts`, `api/src/features/projects/projects.testruns.ts`, `api/src/features/projects/projects.testqueue.ts`, `api/src/shared/hosts.ts`, `api/src/seed/demo.testqueue.ts`. Follow: `api/src/features/trust/trust.routes.ts`.
5. web — `feat(instance-queue): web — the wait, « Tu peux prendre la main » and « File de test »`
   - Open: `web/src/features/sessions/data/sessionView.ts`, `web/src/features/sessions/ui/Dock.tsx`, `web/src/features/sessions/ui/SessionBits.tsx`, `web/src/features/workbench/ui/TestQueue.tsx`, `web/src/features/workbench/ui/testQueue.ts`, `web/src/features/servers/ui/ServerProject.tsx`. Follow: `web/src/features/sessions/data/useCancelQuotaWaitMutation.ts`.

## Tests
- Everywhere: temporary repositories, small fake servers on free ports, a temporary Claude home, `SELO_OPS_URL` always a stub. Never Kookiz, its checkout nor its ports; never 3900 to 3902.
- selo-flow (1): free, taken by each kind of holder, three sessions in order, two asking at once, the same one twice; the turn kept before any server runs; given back by a stop, a failed start, a dead session (its servers stopped); `test` and `untest` in the queue, a branch switched by hand; the agreement and the stop refused inside a session; Selo Ops absent, too old, back within 30 s; no `fixed_ports`: outputs and files as before.
- selo-flow (2): the rules' own tests (sizes, pointers, copies).
- api (3): both kinds of wait, their state, « à traiter » and events; a turn sent once, across a restart and a failed resume; a session at work, over quota or with the CLI off passed over; stopped, archived, crashed, over its usage limit, holding then waiting; a worktree's API gives nothing.
- api (4): a loan over a ticket, a plain app, one « Lancé ailleurs » (confirmed, pid changed, unknown); no `Origin` refused; over a browser test, next; given back before the others, a restart failing, the branch gone meanwhile; « Tester » behind a test, « Validé » refused, passes unchanged; Selo Ops restarted in each state; the demo holds one project per state.
- web: the texts per holder, rank and refusal; the block's new states; « Validé » disabled; nothing on a project with slots.
- browser (demo, this project's own slot): at 1280 px and 360 px, both themes: a wait behind a ticket handed over then given back, one behind a browser test, « Tester » waiting its turn, a confirmed « Lancé ailleurs ».

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-flow
- [x] Stage 3 — api
- [x] Stage 4 — api
- [x] Stage 5 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
