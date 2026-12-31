# ADR 0022: After a break, return to the earlier level instead of building it again

Date: 2026-12-31 · Status: accepted (amends ADR 0005 and ADR 0010)

## Context

The level (ADR 0005) was a single number: 0.7 per week without running, then the normal ramp. It
served two purposes at once, how much load is safe *now* and how fit the athlete *is*. After two
weeks off the first is about half, but the second has barely changed: Houmard et al. (1992) found
VO2max 4 % and time to exhaustion 9 % lower after 14 days without training. With one number the
planner treated the rebuild as new fitness. A 40 km/week runner needed 13–14 weeks to get back to
40 km after two weeks off. Four weeks off led to a 7 km week with a 3 km long run, because the
long run only looked at the last four calendar weeks.

The second easy-only week promised by ADR 0010 also disappeared as soon as the first was completed,
because it was derived from the number of layoff weeks ending *last week*.

## Decision

The level becomes a small state (`LevelState`, `planner/level.ts`) that remembers the established
level before the break. The log replay and the forward simulation both use its one transition,
`absorbWeek`, so a planned holiday and one that happened give the same return.

- **Drop.** The first two missed weeks work as before (0.7 each). After that an empty week costs
  10 % instead of 30 %, and the established level fades by 5 % per week.
- **Return.** The first week back runs at the reduced level. Then the volume grows by a fixed step
  so that the return takes about as long as the break did, at most 25 % of the established level per
  week. The 10 % limit applies again beyond the established level.
- **Injury or illness.** When such a block covers part of a layoff week, the steps are half as big
  and there is one more easy-only week.
- **Missed training is measured in weeks, as a sum of shares.** A break from Thursday to Wednesday
  counts as what it was. Below half a week it is a missed run, not a break.
- **Step-back weeks are skipped during the return**: the break already unloaded the body.
- **Long run.** The longest run comes from the last four weeks *of training*, so a break does not
  erase it. It fades with the established level and is still limited to 60 % of the week.
- **Easy-only weeks** are counted down in the state.
- **No progress.** An established level the athlete does not go back to fades by 5 % per week.

Share of the volume before the break, week by week, when the return is followed:

| Time off | Vacation, other, or no reason | Injury or illness |
| -------- | ----------------------------- | ----------------- |
| 1 week   | 70 · 95 · 100                 | 70 · 83 · 95 · 100 |
| 2 weeks  | 49 · 74 · 99                  | 49 · 62 · 74 · 87 · 99 |
| 4 weeks  | 40 · 52 · 65 · 78 · 90        | nine weeks to 90 |

## Consequences

- The weekly increase during the return exceeds 10 %, on purpose: it is ground already covered.
  Only easy running is planned for its first weeks, and the week notes say why the volume climbs.
- The planner knows about an injury or illness only when a block says so. Without one, a gap in the
  log is treated like a vacation. The form for breaks says that the reason matters.
- The reduced start is the coaching convention of about half the load after two weeks. The step
  size, the fading and the factor for injuries are judgement calls; evidence on return schedules is
  thin. They are constants in `level.ts`.
- The taper is unchanged: a break that runs into it still leaves a lower taper.
- Nothing new is stored (ADR 0001), so existing plans pick this up at once.
