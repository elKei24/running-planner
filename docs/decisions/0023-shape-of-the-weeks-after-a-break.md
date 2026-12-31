# ADR 0023: Shape of the weeks after a break

Date: 2026-12-31 · Status: accepted (amends ADR 0022)

## Context

ADR 0022 set the volume of the weeks after a break. How they turned into runs was left as it was,
and gave poor weeks, most visibly when a break ended midweek:

- The long run kept its old distance up to 60 % of the week (ADR 0014), so the other runs took most
  of the cut: 16 + 9 + 16 + 20 km became 6 + 6 + 18 km.
- Easy runs could shrink to 4 km, far below what the athlete is used to.
- Blocked days in the week a break ends reduced the already reduced level again. With three days
  blocked, half a week became 29 % of a week. It then counted as cut short, so the week after was held low too.
- The shorter long runs of the return pushed the one from before the break out of the four-week
  window, so the long run did not come back with the volume.

## Decision

While the athlete is returning from a break (`isReturningFromBreak`):

- The long-run floor of ADR 0014 is scaled by current level / established level.
- Easy runs are dropped rather than planned below `returnEasyRunKm`: 8 km, or 90 % of the usual easy
  run if that is shorter. A single easy run may still be shorter.
- Blocked days are taken off the *established* level. The week is planned at the smaller of that and
  the reduced level, instead of multiplying the two cuts.
- Weeks of the return are part of the long-run window but do not push normal weeks out of it.

## Consequences

- The first weeks back have fewer running days than the athlete asked for, with more rest between.
- The weekly volume after a break is as in ADR 0022, except in a week with blocked days, where it is
  higher. All of it is easy running.
- 8 km and 90 % are judgement calls.
