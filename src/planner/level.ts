import type { LevelState } from '@/domain/types';

export const MAX_WEEKLY_RAMP = 1.1;
/** Missed training, in weeks, after which the level falls more slowly and earlier fitness starts to fade. */
export const FULL_LOSS_WEEKS = 2;
/** From then on a missed week costs only this share of the usual loss: -10 % instead of -30 % when empty. */
export const LATE_LOSS_SHARE = 1 / 3;
/** What is left of the established level after each such week, and after each week of the return without progress. */
export const RETENTION = 0.95;
/** The return never adds more than this share of the established level per week. */
export const MAX_RETURN_STEP = 0.25;
/** After an injury or illness the return takes this many times as long. */
export const CAUTIOUS_RETURN_FACTOR = 2;
/** Below this share of the level a week counts as cut short: the next one repeats the level before it grows. */
export const CUT_SHORT_RATIO = 0.75;
/** From this much missed training on, in weeks, it was a break and not just a missed run. */
export const BREAK_WEEKS = 0.5;
/** Within 3 % of the established level the return is complete. */
const RETURNED = 0.97;

/**
 * How the sustainable weekly "level" responds to one week of actual load.
 *
 * `ratio` is actual / level. The response is piecewise linear and monotone:
 *   - ratio >= 1       → level grows with the actual load, at most +10 %
 *   - 0.85 <= r < 1    → unchanged (small deviations are noise, not detraining)
 *   - 0.5  <= r < 0.85 → mild reduction down to -15 %
 *   - r < 0.5          → a layoff week, down to -30 % for a week with no running
 *
 * This is how much the *load* should drop: 70 % after one week off, about 50 %
 * after two. `absorbWeek` adds the memory of the level before the break.
 */
export function levelResponse(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio < 0) return 1;
  if (ratio >= 1) return Math.min(ratio, MAX_WEEKLY_RAMP);
  if (ratio >= 0.85) return 1;
  if (ratio >= 0.5) return 0.85 + (0.15 * (ratio - 0.5)) / 0.35;
  return 0.7 + (0.15 * ratio) / 0.5;
}

export function settledLevel(km: number): LevelState {
  return { km, establishedKm: km, returnStepKm: 0, missedWeeks: 0, retained: 1, hold: false, cautious: false, layoffWeeks: 0, easyWeeks: 0 };
}

/** Below the level established before a break, and on the way back to it. */
export function isReturning(level: LevelState): boolean {
  return level.establishedKm > level.km;
}

/** Returning from an actual break. It already unloaded the body, so step-back weeks can wait. */
export function isReturningFromBreak(level: LevelState): boolean {
  return isReturning(level) && level.missedWeeks >= BREAK_WEEKS;
}

/** Highest level the return allows next week: the first week back holds, then one step at a time. */
export function returnKm(level: LevelState): number {
  return level.hold ? level.km : Math.min(level.establishedKm, level.km + level.returnStepKm);
}

/** Earlier fitness fades: the established level comes down, but never below the current one. */
export function fade(level: LevelState): LevelState {
  return { ...level, establishedKm: Math.max(level.km, level.establishedKm * RETENTION), retained: level.retained * RETENTION };
}

/**
 * The level after a week in which `ratio` = actual / level was run (ADR 0022).
 * `medical`: an injury or illness block covers part of the week. `weekFraction`
 * is the share of the week that counts (a partial first week).
 */
export function absorbWeek(before: LevelState, ratio: number, medical = false, weekFraction = 1): LevelState {
  const layoff = ratio < 0.5;
  const dropped = ratio < 0.85;
  const layoffWeeks = layoff ? before.layoffWeeks + 1 : 0;
  const cautious = before.cautious || (layoff && medical);
  const easyWeeks = layoff ? Math.max(before.easyWeeks, Math.min(2, layoffWeeks) + (cautious ? 1 : 0)) : Math.max(0, before.easyWeeks - 1);

  let next: LevelState = { ...before, layoffWeeks, cautious, easyWeeks, hold: ratio < CUT_SHORT_RATIO };
  if (dropped) {
    const late = before.missedWeeks >= FULL_LOSS_WEEKS;
    const loss = (1 - levelResponse(ratio)) * (late ? LATE_LOSS_SHARE : 1);
    next.km = before.km * (1 - loss);
    next.missedWeeks = before.missedWeeks + (1 - ratio) * weekFraction;
    if (late) next = fade(next);
    // The way back takes about as long as the break did.
    const slower = cautious ? CAUTIOUS_RETURN_FACTOR : 1;
    next.returnStepKm = Math.min(
      (next.establishedKm * MAX_RETURN_STEP) / slower,
      (next.establishedKm - next.km) / (Math.max(1, next.missedWeeks) * slower),
    );
  } else if (ratio > 1) {
    next.km = Math.min(before.km * ratio, Math.max(before.km * MAX_WEEKLY_RAMP, returnKm(before)));
  }
  if (next.km >= next.establishedKm * RETURNED) return { ...settledLevel(next.km), layoffWeeks, easyWeeks };
  return next;
}
