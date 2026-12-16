# ADR 0021: Adherence is measured against the plan as it stood

Date: 2026-12-16 · Status: accepted

## Context

The plan-health card on the week view says "Last 4 weeks: N % of planned volume". Until now N
compared each completed week's log with `expectedKm` from the fitness replay (ADR 0004, 0005),
which is the *level* the week started from, not what the plan asked for. The two differ whenever
the plan deliberately asks for less than the level: a step-back week (80 %), a week with blocked
days, a tune-up race week, the taper, and an athlete whose current volume is above the peak
setting. A runner following the plan to the letter saw 81 % for every step-back week, four weeks
of "a few sessions slipped" after a planned holiday, and "most of the recent plan was missed"
during the taper. After one genuinely missed run the card also read as if the plan never caught
up, because the miss stayed in the four-week window while the model kept the bar where it was.

The fitness model itself is not at fault: the level is meant to respond to load relative to the
level (ADR 0005), and the forward simulation in `volume.ts` makes the same assumptions. The card
simply labelled the wrong number as "planned".

## Decision

`planner/adherence.ts` rebuilds, for each of the last four completed weeks since the baseline
week, the plan as the athlete saw it on that week's Monday: the planner is run as of that Monday
with the log up to then (plus today's events, so a block entered later still counts). The week's
`targetKm` is the planned volume; the log from the plan's creation on, skipped entries excluded,
is the actual volume. The card compares those two sums. Weeks with nothing planned (a fully
blocked week) are left out of the percentage.

The fitness replay and `expectedKm` are unchanged; `expectedKm` is documented as the model's
expectation, not the plan.

## Consequences

- Following the plan reads as 100 %, through step-backs, blocks, tune-up races and the taper.
  Running more than the plan is reported as such, whichever phase.
- A missed run counts against the week it was missed in, and only that week. The weeks after it
  are judged against the plan they actually showed, which is lower; they read as met when they are.
- Nothing new is stored (ADR 0001). The card costs up to four extra planner runs, each on a state
  with a shorter log, computed in a signal alongside the schedule.
- The reconstruction uses today's athlete settings and events. Changing the peak volume or the
  days per week therefore also changes what past weeks "asked for". Re-baselining (ADR 0004)
  resets the window, as it does for the fitness replay.
