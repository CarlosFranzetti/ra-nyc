# CLAUDE.md

Standing instructions for this repository. These are rules, not suggestions —
they hold across sessions unless the owner changes them here.

## Code review cadence

**Run the Sonnet code review only every 7th landing on `main`. Never on the
others.**

The review is a model call over the diff and it is the only genuinely expensive
thing in this project's workflow — the test suites are local processes and cost
nothing but wall-clock time. Running a review on every push spends real money to
re-read code that has not meaningfully changed since the last one.

The counter is the repository itself, so there is no state file to keep in step:

```bash
git rev-list --count --first-parent origin/main
```

First-parent, deliberately — it counts one per merge rather than one per commit,
so "7 commits" means seven things *landing*, which is what the rule is about. A
merge with eight commits behind it is one landing.

Review when that count is a multiple of 7. Otherwise skip it silently: do not
announce that a review was skipped, and do not offer to run one anyway.

Two exceptions, both narrow:

- The owner explicitly asks for a review. An explicit ask always wins.
- A change touches money, credentials, or anything that writes to a user's
  account — `src/lib/donate.ts`, `/api/image`'s allowlist, `/api/backfill`'s
  bearer check, rate-limit headers. These get reviewed on the spot regardless of
  the count, because the failure mode is not "a bug ships" but "money or a
  secret goes somewhere it should not".

Last review: landing 105 (2026-11-30), the player's recovery work and the
venue code, both already live because the owner had merged by hand. Four
real defects, three proved by running them: "See on the map" sent a car to a
point the venue sheet had just refused as unverified; the venue sheet waited
on the venues file with no time limit; a restored set whose first build
failed played from the top and saved the top over its place; the lock
screen's Previous on a restored first set left Play dead. All four fixed
with a check each. The two reviews before it found three defects each; so
far every review has paid for itself. **A landing the owner makes by hand
counts like any other: if the count lands on a multiple of seven that way,
run the review on that diff as soon as you see it.**

**Recount before deciding, in a full clone.** The command is the truth and
the note is not — but the command only tells the truth when it can see the
whole history. Cloud sessions start from a shallow clone (depth 50), where
`rev-list --count` counts only what was fetched: that is how this note came
to record a review at "landing 56" and before that "60" against a command
reading "52". Run `git fetch --unshallow origin` first (it is a no-op in a
full clone). In a full clone `main` stood at **100** on 2026-11-18, so the
reviews recorded above were really in the high nineties. Next review falls
on the next multiple of seven the full count reports. It stood at 105 on
2026-11-30, so the next is 112.

## Tests

Run the suites freely — they are local and cost nothing but time. Pipe output
through `tail`; a full untruncated dump of all eight suites is thousands of
tokens of PASS lines nobody reads.

```
npm run test          # Vitest units
npm run test:all      # typecheck, then units + player, search, layout, preview,
                      # donate, settings, offline, playlist, map and desktop e2e (~5 minutes;
                      # on the cloud container it can exceed a 10-minute command
                      # limit because offline builds first — run it in the
                      # background, or run offline and playlist on their own)
```

`test:all` starts with `npm run typecheck`, and that is not decoration.
Vercel builds the API with esbuild, which strips types without checking them,
so a type error is not a build failure — it is a 500 in production. That is
exactly how `/api/backfill` shipped using `SEARCH_AHEAD_DAYS` without importing
it: every suite passed, the deploy went green, and the endpoint threw a
`ReferenceError` on every call until someone happened to run `tsc`.

The `tests/agent-*.mjs` probes from the 2026-10-26 bug hunt are gone: the
repair pass promoted the ones that earned it into `tests/playlist.e2e.mjs` (55
checks; 12 of the first 49 pass against the pre-repair source, so they bite)
and the artist-resolution units, and deleted the rest. The hunt itself is in
`docs/agent-transcript-2026-10-26.md`. If a future hunt leaves probes, keep
them out of `test:all` until they are promoted.

A suite must not depend on what the network happens to allow. The sandbox's
reach changes: in November 2026 it could suddenly load Vercel's analytics
script, which replaced the stand-in `window.va` the search suite listens
through, and four checks went red with nothing wrong in the app. Stub or
block every outside host a suite could touch.

**`npm run test:live` plays real SoundCloud streams, and is not in
`test:all`.** It is the one exception to the rule above and it is an exception
on purpose. Every suite fakes the SoundCloud widget, and for weeks the fake
behaved better than the real thing: the real widget answers `load()` with a
PLAY for the track it is *leaving*, sends PAUSE-then-PLAY on every ordinary
start, and can be slow, which a fake that is either instant or dead never is.
That is how a watchdog shipped that skipped any set slower than twenty seconds
to come up ("Can't play this one · skipping…" over a set with nothing wrong
with it) and passed 99 checks doing it. Run `test:live` by hand after touching
`src/lib/players/` or the watchdog in `PlayerContext`; `BASE=https://ra-nyc.vercel.app`
points it at what is deployed. It needs the session proxy to reach SoundCloud
(it reads `HTTPS_PROXY`), production for its data, and five minutes. When it
teaches you something about the widget, put that behaviour into the fake in
`tests/playlist.e2e.mjs` so the offline suite learns it too.

**Run the e2e suites one at a time.** They are timing-sensitive under load:
with several agents running browser suites at once (load average 9) the
playlist suite failed one to three checks per run, different ones each time,
on code that passes 154 of 154 alone. A failure on a busy machine is
unconfirmed, not a pass and not a defect: re-run it alone before believing
either. When several agents need suites, give each its own `E2E_PORT` range
and tell them to run in sequence.

The e2e suites each spawn their own Vite server on a fixed port. If one fails
with `EADDRINUSE`, a previous run left a server behind — pass `E2E_PORT=<free
port>` rather than killing processes blindly.

## Git

- Develop on a `claude/<topic>` branch, open a PR, merge it. Never commit
  directly to `main`.
- **The owner sometimes merges the working branch by hand**, and GitHub then
  deletes it. A push that reports `[new branch]` for a branch you have been
  pushing all day means exactly that: fetch `main`, check production (the
  merge is a deploy of whatever was on the branch, tested or not), rebase
  what is left, and recount landings. Keep the branch in a state you would be
  content to see live.
- **Commit as soon as it typechecks.** Agents were interrupted three times in
  one round (two usage limits, one pause) with work that existed only in a
  working directory.
- **Squash merges are disabled on this repository.** Use a normal merge; a
  squash attempt returns `405`.
- **Branch deletion is impossible from a session.** Both routes are blocked at
  the proxy: `git push --delete` returns 403 on `git-receive-pack`, and the REST
  `DELETE` returns 403 with *"Write access to this GitHub API path is not
  permitted through this proxy."* Do not retry them; list the merged branches
  for the owner to delete on github.com instead.

## Deploys

**Only `main` builds.** `vercel.json` sets `git.deploymentEnabled` to false
for `claude/*`, so pushing to a working branch costs nothing on Vercel and
there is no preview URL to look at. Test locally; `test:live` runs the working
tree against production's data and real SoundCloud.

Vercel deploys `main` automatically. Confirm the production deployment reached
`READY` before reporting a deploy as done — a merge is not a deploy.

**Production is readable from a session.** Direct egress is blocked — `curl
https://ra-nyc.vercel.app/...` returns `CONNECT tunnel failed, 403` — but the
Vercel MCP server's `web_fetch_vercel_url` fetches the deployment from Vercel's
side and works:

```
web_fetch_vercel_url("https://ra-nyc.vercel.app/api/health")
```

Use it. `/api/health` answers whether the database is configured, reachable, has
its tables and how much of the search window is indexed; `/api/search?q=` proves
a fix actually landed. This was believed impossible for several rounds, and the
cost was asking the owner to read JSON off their phone and type it back.

Project `prj_PeaknPbv6DenbJgnwy6Qd1Jpbqot`, team `team_2sVeVCDGjXW2eMc1O6Qr78l5`.

## Where the rest is written down

- **[memorystate.md](./memorystate.md)** — the running journal: every decision
  and why, the open questions, and the map of the code.
- **[readthis.md](./readthis.md)** — everything outstanding that needs a human.
- **[INSTALL.md](./INSTALL.md)** — running, configuring and deploying it.
- **[ROADMAP.md](./ROADMAP.md)** — what is next, in priority order.
