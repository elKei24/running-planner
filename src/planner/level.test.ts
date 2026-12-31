import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { LevelState } from '@/domain/types';
import { absorbWeek, isReturning, returnKm, settledLevel } from './level';

/** Percent of the level before the break, week by week: `off` empty weeks, then following the return. */
function comeback(off: number, medical = false): { back: number[]; lowest: LevelState } {
  let level = settledLevel(100);
  for (let i = 0; i < off; i++) level = absorbWeek(level, 0, medical);
  const lowest = level;
  const back: number[] = [];
  for (let i = 0; i < 30 && (i === 0 || isReturning(level)); i++) {
    const km = returnKm(level);
    back.push(Math.round(km));
    level = absorbWeek(level, km / level.km);
  }
  return { back, lowest };
}

describe('absorbWeek', () => {
  it('returns to the level before the break in about as many weeks as the break took', () => {
    expect(comeback(1).back).toEqual([70, 95, 100]);
    expect(comeback(2).back).toEqual([49, 74, 99]);
    expect(comeback(4).back).toEqual([40, 52, 65, 78, 90]);
  });

  it('takes twice as long after an injury or illness', () => {
    expect(comeback(1, true).back).toEqual([70, 83, 95, 100]);
    expect(comeback(2, true).back).toEqual([49, 62, 74, 87, 99]);
    expect(comeback(4, true).back).toHaveLength(9);
  });

  it('loses load more slowly after two weeks, and part of the established level with it', () => {
    expect(comeback(3).lowest).toMatchObject({ missedWeeks: 3, layoffWeeks: 3 });
    expect(comeback(3).lowest.km).toBeCloseTo(44.1);
    expect(comeback(3).lowest.establishedKm).toBeCloseTo(95);
    expect(comeback(8).lowest.km).toBeGreaterThan(25);
    expect(comeback(8).lowest.establishedKm).toBeCloseTo(100 * 0.95 ** 6);
  });

  it('gives the same way back when the break does not line up with the calendar weeks', () => {
    // Off from Thursday to Wednesday two weeks later: half a week, a full one, half a week.
    let level = absorbWeek(absorbWeek(settledLevel(100), 0.5), 0);
    level = absorbWeek(level, 50 / level.km);
    expect(level.establishedKm).toBe(100);
    expect(level.km + 2 * level.returnStepKm).toBeGreaterThan(90);
  });

  it('counts down the easy-only weeks: one, two after a longer break, one more when medical', () => {
    const easy = (off: number, medical: boolean) => comeback(off, medical).lowest.easyWeeks;
    expect([easy(1, false), easy(2, false), easy(4, false)]).toEqual([1, 2, 2]);
    expect([easy(1, true), easy(2, true)]).toEqual([2, 3]);
    const afterOne = absorbWeek(comeback(2).lowest, 1);
    expect(afterOne).toMatchObject({ easyWeeks: 1, layoffWeeks: 0 });
    expect(absorbWeek(afterOne, 1.5).easyWeeks).toBe(0);
  });

  it('does not treat a step-back week as a break', () => {
    expect(isReturning(absorbWeek(settledLevel(100), 0.8))).toBe(false);
  });

  it('stays bounded for any sequence of weeks', async () => {
    await fc.assert(
      fc.property(fc.array(fc.record({ ratio: fc.double({ min: 0, max: 3, noNaN: true }), medical: fc.boolean() }), { maxLength: 30 }), (weeks) => {
        let level = settledLevel(50);
        for (const { ratio, medical } of weeks) {
          const next = absorbWeek(level, ratio, medical);
          expect(next.km).toBeGreaterThanOrEqual(level.km * 0.7 - 1e-9);
          expect(next.km).toBeLessThanOrEqual(Math.max(level.km * 1.1, level.establishedKm) + 1e-9);
          expect(next.establishedKm).toBeGreaterThanOrEqual(next.km);
          expect(next.returnStepKm).toBeGreaterThanOrEqual(0);
          level = next;
        }
      }),
    );
  });
});
