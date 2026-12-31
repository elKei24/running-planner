# Roadmap and iteration log

## Iteration 1 – MVP (done)

- Pure planner: fitness replay, periodisation, volume curve, week template, race/block overlays,
  warnings. Property-based tests with fast-check.
- Store: validated schema, migration scaffold, localStorage persistence, Preact signals.
- UI: setup, week view with logging, plan overview, log, events, settings with JSON/ICS export.
- PWA manifest + service worker. CI (typecheck, lint, test, build) and GitHub Pages deployment.
- Docs: architecture, training science, ADRs.

## Iteration 2 – full version (done)

- Units preference (km/mi) in the state document; schema v2 and the first migration (ADR 0007).
- GPX/TCX import to pre-fill a log entry (ADR 0008).
- "Can't run this day" on any future session, implemented as an availability override (ADR 0009).
- Today card and a plan-health card (adherence over the last four weeks, fitness trend) on the week view.
- ICS export honours units and includes distances.

## Iteration 3 – UX and training-science alignment (done)

- Easy-only weeks after a layoff (ADR 0010).
- Long-run share scales with weekly volume (ADR 0011).
- Marathon-pace progression in peak long runs; intervals kept in the first taper week (ADR 0012).
- Session titles and descriptions follow the units preference.
- Week notes explain every adjustment (step-back, block, race, return-to-running).

## Follow-ups (done)

- Node 26 and the latest dependency majors (see ADR 0003).
- Custom race distances (e.g. 6 km) for tune-up races, the goal race and the reference race,
  via a "Custom…" option on every distance picker. The planner never depended on presets.

- Build strategy setting: steady ramp, or build fast then maintain before a 12-week marathon
  block, for horizons beyond 24 weeks (ADR 0015).

- Past races: enter a race after the fact with its result, log it, use it for paces, and get the
  recovery days even when the race was before the current week (ADR 0016).

- The current week follows the log: runs on rest days count, missed key sessions move to a later
  day when the spacing allows (ADR 0019).

- Run days and quality days are chosen by comparing layouts instead of a fixed order of
  preference, so weeks with days taken stay evenly spread (ADR 0020).

- The week availability form starts with every day of the chosen week that no break or injury
  blocks, instead of the default run days.

- The plan-health card compares the last weeks with what the plan asked for, rebuilt as of each
  week's Monday, instead of with the fitness model's level (ADR 0021).

- After a break the plan returns to the earlier volume in about as many weeks as the break took,
  more slowly after an injury or illness, instead of building it again from the reduced level
  (ADR 0022).

- The first weeks after a break have fewer runs of a familiar length, a long run that shrinks with
  the week, and are not cut twice when the break ends midweek (ADR 0023).

- Easy runs keep the length the athlete usually runs, taken from the log. Running days are added as
  the volume allows, up to the number set (ADR 0024).

## Open ideas (not scheduled)

- GPX/FIT file import for logging.
- Optional sync via a user-provided WebDAV/S3-compatible endpoint (still no app backend).
- Heart-rate based effort guidance.
- Localisation (miles, languages).
