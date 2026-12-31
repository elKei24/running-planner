# ADR 0024: The length of easy runs comes from the log

Date: 2026-12-31 · Status: accepted (amends ADR 0023)

## Context

The planner always filled the number of running days the athlete set, down to easy runs of 4 km. An
athlete with a long run of half the week and usual easy runs of 9 km was given runs of 6 km. ADR 0023
set a minimum after a break, but estimated the usual easy run from the weekly volume.

## Decision

- `typicalEasyRunKm` takes the median of up to 12 recent runs from completed weeks. The log does not
  record the kind of run, so the longest run of each week, the shortest one in weeks with three or
  more runs, and races are left out. With fewer than four such runs it is unknown, and the earlier
  rules apply (4 km, or ADR 0023 after a break).
- An easy run gets its own day only if all easy runs reach 90 % of that length (between 4 and 10 km).
  The days per week in the settings become a maximum. The taper is exempt: it keeps the frequency.
- When a day is dropped, warm-up and cool-down of the quality sessions take part of its distance, up
  to the typical length, so that the remaining easy run does not grow too much. The hard part of the
  session is unchanged.
- The run days are then chosen again for the smaller number of runs, so they stay spread out.

## Consequences

- Weekly volume and long runs are unchanged; only how the rest is split.
- The remaining easy run can be longer than usual just before the next day is added.
- The plan follows the athlete: someone who logs shorter easy runs gets more running days.
- The 90 %, the sample of 12 and the bounds are judgement calls.
