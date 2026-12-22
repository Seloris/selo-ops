minor: `fastlane guided`, a guided review taken up after the work (Selo Ops #307)

The guided review existed only when the prompt asked for it before the work began, so a session launched without it, or already merged, could no longer be read file by file. Selo Ops now launches one on any finished work and writes its list; selo-flow takes the person's first word on it.

- **`/selo-flow:fastlane guided {list file}: {message} [--worktree {name}] --questions none`** (`rules-guided-review.md`, **After the work**): the message is a reply, not a request, so no approach, no size stop and no `reviewer`; the later rounds are the usual `Guided review:` messages. A request that merely starts with the word « guided » stays a request.
- **Three ends**: not merged, the corrections are squashed into the work's commit and its landing registered again (a work never registered stays so); merged, they are a work of their own in a new worktree, with its own landing; nothing changed, no commit.

Version {version}.
