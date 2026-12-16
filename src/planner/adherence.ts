import { addDays, startOfWeek } from '@/domain/dates';
import type { LocalDate } from '@/domain/dates';
import type { PlannerState } from '@/domain/types';
import { plan } from './plan';

/** Completed weeks the plan-health card looks back over. */
export const ADHERENCE_WEEKS = 4;

export interface WeekAdherence {
  startDate: LocalDate;
  /** What the plan asked for that week, as it stood on its Monday. 0 when nothing was planned (a blocked week). */
  plannedKm: number;
  /** What was logged that week from the plan's creation on; skipped entries do not count. */
  loggedKm: number;
}

/**
 * Planned against logged volume for the last completed weeks (ADR 0021).
 *
 * The plan is never stored (ADR 0001), so what a past week asked for is rebuilt
 * by running the planner as of that week's Monday, with the log up to then.
 * That is the week as the athlete saw it on Monday morning: a step-back, a
 * block or a taper counts as planned, and a run skipped earlier shows up as a
 * lower plan from the next week on, not as a shortfall in every week after.
 *
 * Only weeks from the baseline week (ADR 0004) up to, and excluding, the
 * current week are returned, oldest first.
 */
export function adherence(state: PlannerState, todayDate: LocalDate, weeks = ADHERENCE_WEEKS): WeekAdherence[] {
  const anchor = startOfWeek(todayDate);
  const baselineWeek = startOfWeek(state.baselineDate ?? state.createdAt);
  const out: WeekAdherence[] = [];
  for (let n = weeks; n >= 1; n--) {
    const start = addDays(anchor, -7 * n);
    if (start < baselineWeek) continue;
    const end = addDays(start, 7);
    const asOf: PlannerState = { ...state, log: state.log.filter((e) => e.date < start) };
    const week = plan(asOf, start < state.createdAt ? state.createdAt : start).weeks[0];
    if (!week) continue;
    const loggedKm = state.log.reduce((a, e) => a + (!e.skipped && e.date >= start && e.date < end && e.date >= state.createdAt ? e.distanceKm : 0), 0);
    out.push({ startDate: start, plannedKm: week.targetKm, loggedKm: Math.round(loggedKm * 10) / 10 });
  }
  return out;
}
