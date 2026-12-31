import { addDays, diffDays, startOfWeek, weekday } from '@/domain/dates';
import type { LocalDate } from '@/domain/dates';
import type { FitnessEstimate, LogEntry, PlanEvent, PlannerState, WeeklyLoad } from '@/domain/types';
import { absorbWeek, fade, isReturning, settledLevel } from './level';

/** Weeks of training the recent longest run is taken from. */
export const LONG_RUN_WINDOW_WEEKS = 4;

/** Whether an injury or illness block covers any day of the week starting on `weekStart`. */
export function isMedicalWeek(events: PlanEvent[], weekStart: LocalDate): boolean {
  const end = addDays(weekStart, 6);
  return events.some((e) => e.kind === 'block' && (e.reason === 'injury' || e.reason === 'illness') && e.from <= end && e.to >= weekStart);
}

/** Sum the log into Monday-based weeks from `fromWeek` (inclusive) to `toWeek` (exclusive). */
export function weeklyLoads(log: LogEntry[], fromWeek: LocalDate, toWeek: LocalDate): WeeklyLoad[] {
  const out: WeeklyLoad[] = [];
  for (let w = fromWeek; w < toWeek; w = addDays(w, 7)) {
    out.push({ startDate: w, km: 0, runs: 0, longestKm: 0, expectedKm: 0 });
  }
  for (const entry of log) {
    if (entry.skipped || entry.distanceKm <= 0) continue;
    const w = startOfWeek(entry.date);
    if (w < fromWeek || w >= toWeek) continue;
    const idx = Math.round(diffDays(fromWeek, w) / 7);
    const load = out[idx];
    if (!load) continue;
    load.km += entry.distanceKm;
    load.runs += 1;
    load.longestKm = Math.max(load.longestKm, entry.distanceKm);
  }
  return out;
}

/**
 * Estimate current fitness from the declared starting point and the log,
 * replaying every completed week since the baseline date. Only weeks strictly
 * before `anchorDate` (the Monday of the current week) are considered, so the
 * estimate - and therefore the plan - is stable within a week.
 */
export function estimateFitness(state: PlannerState, anchorDate: LocalDate): FitnessEstimate {
  const baseline = state.baselineDate ?? state.createdAt;
  const baselineWeek = startOfWeek(baseline);
  const history = weeklyLoads(state.log, baselineWeek, anchorDate);

  let level = settledLevel(Math.max(0, state.athlete.weeklyKmRecent));
  // Longest run of every week that was not a layoff: a break does not erase the long run.
  const trained: Array<{ longestKm: number; returning: boolean }> = [];
  for (const week of history) {
    // The baseline week may be partial: compare against a pro-rated level.
    let fraction = 1;
    if (week.startDate === baselineWeek) {
      fraction = (7 - weekday(baseline)) / 7;
    }
    const expected = level.km * fraction;
    week.expectedKm = Math.round(expected * 10) / 10;
    if (expected === 0) {
      level = settledLevel(week.km);
      if (week.km > 0) trained.push({ longestKm: week.longestKm, returning: false });
      continue;
    }
    const before = level;
    const ratio = week.km / expected;
    level = absorbWeek(before, ratio, isMedicalWeek(state.events, week.startDate), fraction);
    // Not moving on during the return: do not keep offering a volume from long ago.
    if (isReturning(level) && ratio >= 0.85 && !before.hold && level.km <= before.km) level = fade(level);
    if (ratio >= 0.5) trained.push({ longestKm: week.longestKm, returning: isReturning(level) });
  }

  const recent = history.slice(-LONG_RUN_WINDOW_WEEKS);
  const logLongest = recent.reduce((m, w) => Math.max(m, w.longestKm), 0);
  const freshHistory = trained.length < 2;
  // A declared weekly volume implies runs of at least volume / days.
  const impliedLongest = state.athlete.weeklyKmRecent / Math.max(1, state.athlete.daysPerWeek);
  const beforeBreak = Math.max(
    ...trainingWindow(trained).map((w) => w.longestKm),
    ...(freshHistory ? [state.athlete.longestRecentRunKm, impliedLongest] : []),
  );
  const longRunKm = Math.max(logLongest, beforeBreak * level.retained);

  return {
    levelKm: round1(level.km),
    level,
    longRunKm: round1(longRunKm),
    history,
    source: history.length === 0 ? 'declared' : 'log',
    layoffWeeks: level.layoffWeeks,
  };
}

/** The last weeks of normal training. The shorter weeks of a return are included, but do not push older ones out. */
function trainingWindow<T extends { returning: boolean }>(weeks: T[]): T[] {
  let normal = 0;
  let from = weeks.length;
  while (from > 0 && normal < LONG_RUN_WINDOW_WEEKS) if (!weeks[--from]!.returning) normal++;
  return weeks.slice(from);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
