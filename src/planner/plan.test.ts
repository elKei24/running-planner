import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { addDays, startOfWeek, weekday } from '@/domain/dates';
import type { LogEntry, PlannerState, Schedule } from '@/domain/types';
import { plan } from './plan';

function baseState(partial: Partial<PlannerState> = {}): PlannerState {
  return {
    version: 2,
    createdAt: '2026-11-02',
    athlete: {
      weeklyKmRecent: 40,
      longestRecentRunKm: 16,
      daysPerWeek: 5,
      longRunDay: 6,
      peakWeeklyKm: 75,
      referenceRace: { distanceKm: 10, timeSec: 48 * 60 },
    },
    goal: { date: '2027-03-14', distanceKm: 42.195, targetTimeSec: 3 * 3600 + 45 * 60 },
    events: [],
    log: [],
    prefs: { units: 'km' },
    ...partial,
  };
}

const weekKm = (s: Schedule, i: number) => s.weeks[i]!.sessions.reduce((a, x) => a + x.distanceKm, 0);
const longRun = (s: Schedule, i: number) => s.weeks[i]!.sessions.find((x) => x.type === 'long');

describe('plan', () => {
  it('covers every week from the current week to race week, ending with the race', () => {
    const s = plan(baseState(), '2026-11-04');
    expect(s.anchorDate).toBe('2026-11-02');
    expect(s.weeks).toHaveLength(19);
    const last = s.weeks[18]!;
    expect(last.isRaceWeek).toBe(true);
    const race = last.sessions.find((x) => x.type === 'race')!;
    expect(race.date).toBe('2027-03-14');
    expect(race.distanceKm).toBe(42.195);
    expect(race.raceEventId).toBe('goal');
    expect(s.warnings).toEqual([]);
  });

  it('is deterministic', () => {
    const a = plan(baseState(), '2026-11-04');
    const b = plan(baseState(), '2026-11-04');
    expect(a).toEqual(b);
  });

  it('does not change within a week as days pass while the plan is followed (stable anchor)', () => {
    const mon = plan(baseState(), '2026-11-09');
    const log = mon.weeks[0]!.sessions.slice(0, 3).filter((x) => x.distanceKm > 0).map((x) => ({ id: x.id, date: x.date, distanceKm: x.distanceKm }));
    const thu = plan(baseState({ log }), '2026-11-12');
    expect(thu.weeks.map((w) => w.sessions)).toEqual(mon.weeks.map((w) => w.sessions));
    expect(thu.weeks[0]!.notes).toEqual(mon.weeks[0]!.notes);
  });

  describe('the current week follows the log', () => {
    // Week of 2 Nov as planned: Mon rest · Tue easy · Wed tempo · Thu easy · Fri easy · Sat rest · Sun long.
    const original = plan(baseState(), '2026-11-02');
    const planned = original.weeks[0]!.sessions;
    const run = (date: string, distanceKm: number): LogEntry => ({ id: date, date, distanceKm });

    it('has the shape these tests rely on', () => {
      expect(planned.map((x) => x.type)).toEqual(['rest', 'easy', 'tempo', 'easy', 'easy', 'rest', 'long']);
    });

    it('counts a run on a rest day and drops the next easy run for it', () => {
      const s = plan(baseState({ log: [run('2026-11-02', 8)] }), '2026-11-03');
      const week = s.weeks[0]!;
      expect(week.sessions[0]).toMatchObject({ date: '2026-11-02', type: 'easy', distanceKm: 8, title: 'Ran 8 km' });
      expect(week.sessions[1]).toMatchObject({ type: 'rest', distanceKm: 0 });
      expect(week.sessions.slice(2)).toEqual(planned.slice(2));
      expect(week.sessions.filter((x) => x.distanceKm > 0)).toHaveLength(5);
      expect(week.notes.join(' ')).toContain('logged');
      // Only the current week adapts.
      expect(s.weeks.slice(1).map((w) => w.sessions)).toEqual(original.weeks.slice(1).map((w) => w.sessions));
      // Doing Wednesday's session as planned changes nothing further.
      const wed = plan(baseState({ log: [run('2026-11-02', 8), run('2026-11-04', 6.5)] }), '2026-11-05');
      expect(wed.weeks[0]!.sessions).toEqual(week.sessions);
    });

    it('still counts that run when the rest of the week is re-planned with "Can\'t run"', () => {
      const events: PlannerState['events'] = [{ id: 'a', kind: 'availability', weekOf: '2026-11-02', days: [0, 1, 2, 4, 5, 6] }];
      const week = plan(baseState({ log: [run('2026-11-02', 8)], events }), '2026-11-03').weeks[0]!;
      expect(week.sessions[0]).toMatchObject({ title: 'Ran 8 km', distanceKm: 8 });
      expect(week.sessions[3]!.distanceKm).toBe(0);
      expect(week.sessions.filter((x) => x.distanceKm > 0)).toHaveLength(5);
    });

    it('swaps the long run with an easy run that was run long, and back if the long run is run anyway', () => {
      const followed = [run('2026-11-03', 6.5), run('2026-11-04', 6.5), run('2026-11-05', 6.5)];
      // Friday's easy run turned into 14 km: that is the long run, and Sunday gets the easy run.
      const sat = plan(baseState({ log: [...followed, run('2026-11-06', 14)] }), '2026-11-07').weeks[0]!;
      expect(sat.sessions[4]).toMatchObject({ date: '2026-11-06', type: 'long', title: planned[6]!.title });
      expect(sat.sessions[6]).toMatchObject({ date: '2026-11-08', type: 'easy', title: planned[4]!.title });
      expect(sat.sessions.filter((x) => x.distanceKm > 0)).toHaveLength(5);
      // The long run on Sunday as first planned: Friday counts as the easy run again.
      const sun = plan(baseState({ log: [...followed, run('2026-11-06', 14), run('2026-11-08', 16)] }), '2026-11-08').weeks[0]!;
      expect(sun.sessions).toEqual(planned);
      expect(sun.notes).toEqual(original.weeks[0]!.notes);
    });

    it('treats today without an entry as not yet logged, and earlier days as missed', () => {
      const tue = [run('2026-11-03', 6.5)];
      // Wednesday, nothing logged for today: the tempo is still on.
      expect(plan(baseState({ log: tue }), '2026-11-04').weeks[0]!.sessions).toEqual(planned);
      // Thursday, still nothing for Wednesday: missed, so the tempo takes Thursday's easy run.
      const thu = plan(baseState({ log: tue }), '2026-11-05').weeks[0]!;
      expect(thu.sessions[2]).toMatchObject({ type: 'rest', distanceKm: 0 });
      expect(thu.sessions[3]).toMatchObject({ date: '2026-11-05', type: 'tempo', title: planned[2]!.title });
      expect(thu.sessions[3]!.description).toContain('Moved from Wed');
      // Marking today as skipped settles it straight away.
      const skipped = plan(baseState({ log: [...tue, { id: 'skip', date: '2026-11-04', distanceKm: 0, skipped: true }] }), '2026-11-04').weeks[0]!;
      expect(skipped.sessions).toEqual(thu.sessions);
      // A missed easy run is simply missed.
      expect(plan(baseState(), '2026-11-04').weeks[0]!.sessions).toEqual(planned);
    });
  });

  it('marks days before the plan was created as unplanned and pro-rates that week', () => {
    const s = plan(baseState({ createdAt: '2026-11-05' }), '2026-11-06');
    const first = s.weeks[0]!;
    expect(first.sessions.slice(0, 3).every((x) => x.title === 'Before plan start')).toBe(true);
    expect(weekKm(s, 0)).toBeLessThan(weekKm(s, 1));
  });

  it('builds volume towards the peak and tapers, with the long run peaking before the taper', () => {
    const s = plan(baseState(), '2026-11-02');
    const peakIdx = s.weeks.findLastIndex((w) => w.phase === 'peak');
    expect(weekKm(s, peakIdx)).toBeGreaterThan(70);
    expect(longRun(s, peakIdx)!.distanceKm).toBeGreaterThanOrEqual(26);
    expect(weekKm(s, peakIdx + 1)).toBeLessThan(weekKm(s, peakIdx));
    expect(weekKm(s, peakIdx + 2)).toBeLessThan(weekKm(s, peakIdx + 1));
    expect(s.weeks.filter((w) => w.isStepBack).length).toBeGreaterThanOrEqual(3);
  });

  it('adapts after a skipped week: the next week is lower than originally planned', () => {
    const original = plan(baseState(), '2026-11-02');
    const log: LogEntry[] = [];
    // Follow weeks 0 and 1 exactly, skip week 2 entirely.
    for (const w of original.weeks.slice(0, 2)) {
      for (const x of w.sessions) if (x.distanceKm > 0) log.push({ id: x.id, date: x.date, distanceKm: x.distanceKm });
    }
    const after = plan(baseState({ log }), '2026-11-23');
    const originalWeek3 = weekKm(original, 3);
    const adaptedWeek3 = after.weeks[0]!.sessions.reduce((a, x) => a + x.distanceKm, 0);
    expect(adaptedWeek3).toBeLessThan(originalWeek3);
    expect(after.fitness.levelKm).toBeLessThan(original.fitness.levelKm * 1.05);
    expect(after.fitness.source).toBe('log');
    // ...but it still reaches the peak later.
    const peakIdx = after.weeks.findLastIndex((w) => w.phase === 'peak');
    expect(weekKm(after, peakIdx)).toBeGreaterThan(70);
  });

  it('schedules easy-only weeks after a layoff', () => {
    const original = plan(baseState(), '2026-11-02');
    const log: LogEntry[] = [];
    for (const x of original.weeks[0]!.sessions) if (x.distanceKm > 0) log.push({ id: x.id, date: x.date, distanceKm: x.distanceKm });
    const isQuality = (t: string) => ['tempo', 'intervals', 'marathonPace'].includes(t);
    // One week followed, one week skipped → first week easy only.
    const one = plan(baseState({ log }), '2026-11-16');
    expect(one.fitness.layoffWeeks).toBe(1);
    expect(one.weeks[0]!.sessions.some((x) => isQuality(x.type))).toBe(false);
    expect(one.weeks[0]!.notes.join(' ')).toContain('easy running only');
    expect(one.weeks[1]!.sessions.some((x) => isQuality(x.type))).toBe(true);
    // Two weeks skipped → two easy weeks.
    const two = plan(baseState({ log }), '2026-11-23');
    expect(two.fitness.layoffWeeks).toBe(2);
    expect(two.weeks[1]!.sessions.some((x) => isQuality(x.type))).toBe(false);
    expect(two.weeks[2]!.sessions.some((x) => isQuality(x.type))).toBe(true);
  });

  describe('returning from a break', () => {
    const start = '2026-09-07';
    const back = (off: number) => addDays(start, 7 * (6 + off));
    /** Follow the plan for six weeks, take `off` weeks off, then follow it for ten more. */
    const live = (off: number, reason?: 'vacation' | 'illness') => {
      const state = baseState({ createdAt: start, goal: { date: '2027-04-25', distanceKm: 42.195 }, athlete: { ...baseState().athlete, longestRecentRunKm: 18, peakWeeklyKm: 60 } });
      if (reason) state.events = [{ id: 'b', kind: 'block', from: back(0), to: addDays(back(off), -1), reason }];
      const follow = (monday: string) => {
        const s = plan(state, monday);
        state.log = [...state.log, ...s.weeks[0]!.sessions.filter((x) => x.distanceKm > 0).map((x) => ({ id: x.id, date: x.date, distanceKm: x.distanceKm }))];
        return s;
      };
      const before = Array.from({ length: 6 }, (_, i) => follow(addDays(start, 7 * i)));
      const after = Array.from({ length: 10 }, (_, i) => follow(addDays(back(off), 7 * i)));
      return { before: weekKm(before[5]!, 0), forecast: after[0]!, lived: after.map((s) => s.weeks[0]!) };
    };
    const share = (r: ReturnType<typeof live>, week: number) => r.lived[week]!.targetKm / r.before;
    const hasQuality = (w: Schedule['weeks'][number]) => w.sessions.some((x) => ['tempo', 'intervals', 'marathonPace'].includes(x.type));

    it('goes about 50 % → 75 % → 100 % after two weeks off, without a step-back in between', () => {
      const r = live(2);
      expect(share(r, 0)).toBeCloseTo(0.5, 1);
      expect(share(r, 1)).toBeCloseTo(0.75, 1);
      expect(share(r, 2)).toBeGreaterThan(0.93);
      expect(r.lived.slice(0, 3).some((w) => w.isStepBack)).toBe(false);
      expect(r.lived[1]!.notes.join(' ')).toContain('before the break');
      expect(r.lived[9]!.notes.join(' ')).not.toContain('before the break');
    });

    it('keeps the second easy-only week once the first is done', () => {
      expect(live(2).lived.slice(0, 3).map(hasQuality)).toEqual([false, false, true]);
      expect(live(2, 'illness').lived.slice(0, 4).map(hasQuality)).toEqual([false, false, false, true]);
    });

    it('forecasts on the first day back what following the plan then asks for', () => {
      for (const off of [1, 2, 4]) {
        const r = live(off);
        for (let i = 0; i < 4; i++) expect(Math.abs(r.forecast.weeks[i]!.targetKm - r.lived[i]!.targetKm)).toBeLessThanOrEqual(2);
      }
    });

    it('does not start from scratch after four weeks off', () => {
      const r = live(4);
      expect(share(r, 0)).toBeGreaterThan(0.35);
      expect(share(r, 4)).toBeGreaterThan(0.8);
      expect(r.lived[0]!.sessions.find((x) => x.type === 'long')!.distanceKm).toBeGreaterThanOrEqual(8);
    });

    it('comes back more slowly from an illness than from a vacation', () => {
      const vacation = live(2, 'vacation');
      const illness = live(2, 'illness');
      expect(illness.lived[0]!.targetKm).toBe(vacation.lived[0]!.targetKm);
      for (const i of [1, 2]) expect(illness.lived[i]!.targetKm).toBeLessThan(vacation.lived[i]!.targetKm);
      expect(share(illness, 4)).toBeGreaterThan(0.9);
    });

    it('shrinks the long run with the week and plans fewer runs instead of very short ones', () => {
      const r = live(2);
      const kms = r.lived[0]!.sessions.filter((x) => x.distanceKm > 0).map((x) => x.distanceKm);
      expect(Math.min(...kms)).toBeGreaterThanOrEqual(5);
      expect(Math.max(...kms)).toBeLessThanOrEqual(r.lived[0]!.targetKm / 2 + 0.5);
      // Back at the full volume, the long run is back as well.
      expect(longRun({ weeks: r.lived } as Schedule, 2)!.distanceKm).toBeGreaterThanOrEqual(17);
    });

    it('does not cut the first week back a second time when the break ends midweek', () => {
      // Vacation from Saturday to the Wednesday of the week after next; four running days a week.
      const state = baseState({ createdAt: start, goal: { date: '2027-11-07', distanceKm: 42.195 }, athlete: { ...baseState().athlete, daysPerWeek: 4, longestRecentRunKm: 20 } });
      state.events = [{ id: 'b', kind: 'block', from: '2026-10-24', to: '2026-11-04', reason: 'vacation' }];
      const lived: Schedule[] = [];
      for (let i = 0; i < 11; i++) {
        const s = plan(state, addDays(start, 7 * i));
        lived.push(s);
        state.log = [...state.log, ...s.weeks[0]!.sessions.filter((x) => x.distanceKm > 0).map((x) => ({ id: x.id, date: x.date, distanceKm: x.distanceKm }))];
      }
      const first = lived[8]!; // week of 2 Nov: Thursday to Sunday are free
      const runs = first.weeks[0]!.sessions.filter((x) => x.distanceKm > 0);
      // Four sevenths of the volume before the break, which is less than the reduced level here.
      const fourDays = (first.fitness.level.establishedKm * 4) / 7;
      expect(fourDays).toBeLessThan(first.fitness.levelKm);
      expect(Math.abs(first.weeks[0]!.targetKm - fourDays)).toBeLessThanOrEqual(1);
      expect(runs.every((x) => x.date >= '2026-11-05' && x.distanceKm >= 7)).toBe(true);
      // It counts as the first week back: the next one is a step up, not a repeat.
      expect(lived[9]!.weeks[0]!.targetKm).toBeGreaterThan(first.weeks[0]!.targetKm * 1.2);
    });

    it('plans the same return for a break that is still ahead', () => {
      const vacation = { id: 'v', kind: 'block' as const, from: '2026-12-07', to: '2026-12-20', reason: 'vacation' as const };
      const km = (events: PlannerState['events']) => plan(baseState({ events }), '2026-11-02').weeks.map((w) => w.targetKm);
      const v = km([vacation]);
      const ill = km([{ ...vacation, reason: 'illness' }]);
      expect(v.slice(5, 7)).toEqual([0, 0]);
      expect(v[9]! / v[4]!).toBeGreaterThan(0.9);
      expect(ill[8]!).toBeLessThan(v[8]!);
    });
  });

  it('uses the units preference in generated titles', () => {
    const s = plan(baseState({ prefs: { units: 'mi' } }), '2026-11-02');
    expect(s.weeks[5]!.sessions.find((x) => x.type === 'long')!.title).toMatch(/mi$/);
    expect(s.weeks[s.weeks.length - 1]!.sessions.find((x) => x.title.startsWith('Shakeout'))!.title).toMatch(/mi$/);
  });

  it('inserts a tune-up race with a mini taper and recovery', () => {
    const s = plan(
      baseState({ events: [{ id: 'hm', kind: 'race', date: '2027-01-24', distanceKm: 21.0975, priority: 'B', name: 'Winter Half' }] }),
      '2026-11-02',
    );
    const week = s.weeks.find((w) => w.startDate === '2027-01-18')!;
    const race = week.sessions.find((x) => x.type === 'race')!;
    expect(race.title).toBe('Winter Half');
    expect(week.sessions.some((x) => x.type === 'long')).toBe(false);
    expect(week.notes.join(' ')).toContain('Tune-up race');
    const next = s.weeks.find((w) => w.startDate === '2027-01-25')!;
    expect(next.sessions.some((x) => x.type === 'tempo' || x.type === 'intervals' || x.type === 'marathonPace')).toBe(false);
  });

  it('removes blocked days and reduces that week', () => {
    const s = plan(baseState({ events: [{ id: 'v', kind: 'block', from: '2026-12-24', to: '2026-12-28', reason: 'vacation' }] }), '2026-11-02');
    const plain = plan(baseState(), '2026-11-02');
    const week = s.weeks.find((w) => w.startDate === '2026-12-21')!;
    const blocked = week.sessions.filter((x) => x.description.includes('vacation'));
    expect(blocked).toHaveLength(4);
    expect(blocked.every((x) => x.distanceKm === 0)).toBe(true);
    expect(weekKm(s, week.index)).toBeLessThan(weekKm(plain, week.index) * 0.7);
  });

  it('honours a custom availability week', () => {
    const s = plan(baseState({ events: [{ id: 'a', kind: 'availability', weekOf: '2026-11-16', days: [0, 2, 5] }] }), '2026-11-02');
    const week = s.weeks[2]!;
    const runDays = week.sessions.filter((x) => x.distanceKm > 0).map((x) => weekday(x.date));
    expect(runDays).toEqual([0, 2, 5]);
    expect(week.notes.join(' ')).toContain('availability');
  });

  it('keeps the quality session clear of the long run when its usual day is taken', () => {
    // Four runs a week, long run on Sunday, no running on Wednesday this week.
    const athlete = { ...baseState().athlete, daysPerWeek: 4 };
    const events: PlannerState['events'] = [{ id: 'a', kind: 'availability', weekOf: '2026-11-02', days: [0, 1, 3, 4, 5, 6] }];
    expect(plan(baseState({ athlete }), '2026-11-02').weeks[0]!.sessions.map((x) => x.type)).toEqual(['rest', 'easy', 'tempo', 'rest', 'easy', 'rest', 'long']);
    const week = plan(baseState({ athlete, events }), '2026-11-02').weeks[0]!;
    expect(week.sessions.map((x) => x.type)).toEqual(['rest', 'easy', 'rest', 'tempo', 'easy', 'rest', 'long']);
    // A run on Monday's rest day takes Tuesday's easy run; the tempo still follows two days off.
    const adjusted = plan(baseState({ athlete, events, log: [{ id: 'mon', date: '2026-11-02', distanceKm: 8.4 }] }), '2026-11-03').weeks[0]!;
    expect(adjusted.sessions.map((x) => x.type)).toEqual(['easy', 'rest', 'rest', 'tempo', 'easy', 'rest', 'long']);
    // Three runs a week: Thursday becomes a run day for it, rather than Friday keeping the tempo.
    const three = plan(baseState({ athlete: { ...athlete, daysPerWeek: 3 }, events }), '2026-11-02').weeks[0]!;
    expect(three.sessions.map((x) => x.type)).toEqual(['rest', 'easy', 'rest', 'tempo', 'rest', 'rest', 'long']);
  });

  it('build fast, then maintain: peak volume by week 16, a held middle, and a marathon block', () => {
    const athlete = { weeklyKmRecent: 37, longestRecentRunKm: 21, daysPerWeek: 4, longRunDay: 6 as const, peakWeeklyKm: 70, buildStrategy: 'fast' as const };
    const s = plan(baseState({ createdAt: '2026-11-06', athlete, goal: { date: '2027-12-05', distanceKm: 42.195 } }), '2026-11-06');
    expect(s.weeks).toHaveLength(57);
    expect(s.weeks[15]!.phase).toBe('build');
    // Peak volume is reached by the end of the initial block (week 16 is a step-back week).
    expect(Math.max(...[12, 13, 14, 15].map((i) => weekKm(s, i)))).toBeGreaterThanOrEqual(69);
    const maintain = s.weeks.filter((w) => w.phase === 'maintain');
    expect(maintain).toHaveLength(29);
    for (const w of maintain.filter((w) => !w.isStepBack)) expect(weekKm(s, w.index)).toBeGreaterThanOrEqual(60);
    expect(maintain[0]!.notes.join(' ')).toContain('marathon block starts');
    expect(longRun(s, maintain[2]!.index)!.distanceKm).toBeGreaterThanOrEqual(21);
    const peakIdx = s.weeks.findLastIndex((w) => w.phase === 'peak');
    expect(longRun(s, peakIdx)!.distanceKm).toBeGreaterThanOrEqual(32);
    // The final build block walks the long run up (22 → 27) and every third maintain week is longer.
    const finalBuild = s.weeks.filter((w) => w.phase === 'build' && w.index > 20 && !w.isStepBack).map((w) => longRun(s, w.index)!.distanceKm);
    for (let k = 1; k < finalBuild.length; k++) expect(finalBuild[k]!).toBeGreaterThanOrEqual(finalBuild[k - 1]!);
    expect(finalBuild[finalBuild.length - 1]!).toBeGreaterThanOrEqual(27);
    const boosted = maintain.filter((w) => !w.isStepBack && longRun(s, w.index)!.distanceKm >= 27);
    expect(boosted.length).toBeGreaterThanOrEqual(6);
    // The same athlete on the steady strategy crawls instead.
    const steady = plan(baseState({ createdAt: '2026-11-06', athlete: { ...athlete, buildStrategy: 'steady' }, goal: { date: '2027-12-05', distanceKm: 42.195 } }), '2026-11-06');
    expect(weekKm(steady, 15)).toBeLessThan(50);
    // With a short horizon both strategies agree, and the user is told.
    const short = plan(baseState({ athlete }), '2026-11-02');
    expect(short.weeks.map((w) => w.phase)).toEqual(plan(baseState({ athlete: { ...athlete, buildStrategy: 'steady' } }), '2026-11-02').weeks.map((w) => w.phase));
    expect(short.warnings.some((w) => w.message.includes('steady build'))).toBe(true);
  });

  it('never schedules a shorter long run than the athlete already does', () => {
    const s = plan(baseState({ athlete: { ...baseState().athlete, weeklyKmRecent: 40, longestRecentRunKm: 19, daysPerWeek: 4, peakWeeklyKm: 60 }, goal: { date: '2027-11-07', distanceKm: 42.195 } }), '2026-11-02');
    const first = s.weeks[0]!.sessions.find((x) => x.type === 'long')!;
    expect(first.distanceKm).toBe(19);
    // A step-back week may shrink it, but never below 60 % of that week.
    for (const w of s.weeks.filter((w) => w.phase !== 'taper' && !w.isRaceWeek)) {
      const long = w.sessions.find((x) => x.type === 'long');
      if (long) expect(long.distanceKm).toBeGreaterThanOrEqual(Math.min(19, w.targetKm * 0.6) - 0.5);
    }
    // Created mid-week or on a Friday: the partial week still carries the full long run.
    for (const createdAt of ['2026-11-04', '2026-11-06']) {
      const partial = plan(baseState({ createdAt, athlete: { ...baseState().athlete, weeklyKmRecent: 40, longestRecentRunKm: 19, daysPerWeek: 4, peakWeeklyKm: 60 } }), createdAt);
      expect(partial.weeks[0]!.sessions.find((x) => x.type === 'long')!.distanceKm).toBe(19);
    }
  });

  it('reaches 28–32 km long runs at 60 km/week given a long horizon', () => {
    const s = plan(baseState({ athlete: { ...baseState().athlete, daysPerWeek: 4, peakWeeklyKm: 60 }, goal: { date: '2027-11-07', distanceKm: 42.195 } }), '2026-11-02');
    const peakWeeks = s.weeks.filter((w) => w.phase === 'peak');
    const peakLongs = peakWeeks.filter((w) => !w.isStepBack).map((w) => w.sessions.find((x) => x.type === 'long')!.distanceKm);
    expect(peakLongs.length).toBeGreaterThanOrEqual(2);
    for (const km of peakLongs) expect(km).toBeGreaterThanOrEqual(29.5); // half of a 60 km week
    expect(peakLongs[peakLongs.length - 1]).toBe(30);
    expect(s.warnings.some((w) => w.message.includes('longest planned run'))).toBe(false);
  });

  it('names the binding limit when the long run stays short', () => {
    const lowVolume = plan(baseState({ athlete: { ...baseState().athlete, peakWeeklyKm: 45 }, goal: { date: '2027-11-07', distanceKm: 42.195 } }), '2026-11-02');
    expect(lowVolume.warnings.find((w) => w.message.includes('longest planned run'))!.message).toContain('peak weekly volume');
    const slow = plan(baseState({ athlete: { ...baseState().athlete, peakWeeklyKm: 70, referenceRace: { distanceKm: 10, timeSec: 75 * 60 } }, goal: { date: '2027-11-07', distanceKm: 42.195 } }), '2026-11-02');
    expect(slow.warnings.find((w) => w.message.includes('longest planned run'))!.message).toContain('hours at your easy pace');
  });

  it('warns on short, ambitious or low-volume plans', () => {
    const short = plan(baseState({ goal: { date: '2026-12-20', distanceKm: 42.195 } }), '2026-11-02');
    expect(short.warnings.some((w) => w.level === 'danger')).toBe(true);
    const ambitious = plan(baseState({ goal: { date: '2027-03-14', distanceKm: 42.195, targetTimeSec: 3 * 3600 } }), '2026-11-02');
    expect(ambitious.warnings.some((w) => w.message.includes('ambitious'))).toBe(true);
    const lowVolume = plan(baseState({ athlete: { ...baseState().athlete, weeklyKmRecent: 10, longestRecentRunKm: 5 } }), '2026-11-02');
    expect(lowVolume.warnings.some((w) => w.message.includes('km/week'))).toBe(true);
  });

  it('returns no weeks when the race is in the past', () => {
    const s = plan(baseState(), '2027-03-20');
    expect(s.weeks).toEqual([]);
    expect(s.warnings[0]!.message).toContain('past');
  });

  it('works without any pace reference (effort-based sessions)', () => {
    const st = baseState();
    delete st.athlete.referenceRace;
    delete st.goal.targetTimeSec;
    const s = plan(st, '2026-11-02');
    expect(s.paces).toBeUndefined();
    expect(s.weeks[5]!.sessions.every((x) => x.pace === undefined)).toBe(true);
  });

  it('property: every schedule is well-formed for random athletes, dates and events', async () => {
    const arbDay = fc.integer({ min: 0, max: 6 });
    await fc.assert(
      fc.property(
        fc.record({
          weeklyKmRecent: fc.double({ min: 0, max: 120, noNaN: true }),
          longestRecentRunKm: fc.double({ min: 0, max: 35, noNaN: true }),
          daysPerWeek: fc.integer({ min: 3, max: 7 }),
          longRunDay: arbDay,
          peakWeeklyKm: fc.double({ min: 20, max: 140, noNaN: true }),
        }),
        fc.integer({ min: 1, max: 200 }), // days until race
        fc.integer({ min: 0, max: 6 }), // today offset within the week
        fc.array(
          fc.record({
            offset: fc.integer({ min: 0, max: 200 }),
            km: fc.constantFrom(5, 10, 21.0975, 42.195),
            priority: fc.constantFrom('B', 'C'),
          }),
          { maxLength: 3 },
        ),
        fc.array(fc.record({ offset: fc.integer({ min: 0, max: 200 }), length: fc.integer({ min: 0, max: 14 }) }), { maxLength: 2 }),
        (athlete, daysToRace, todayOffset, races, blocks) => {
          const createdAt = addDays('2026-11-02', todayOffset);
          const state = baseState({
            createdAt,
            athlete: { ...athlete, longRunDay: athlete.longRunDay as 0 | 1 | 2 | 3 | 4 | 5 | 6 },
            goal: { date: addDays(createdAt, daysToRace), distanceKm: 42.195 },
            events: [
              ...races.map((r, i) => ({ id: `r${i}`, kind: 'race' as const, date: addDays(createdAt, r.offset), distanceKm: r.km, priority: r.priority as 'B' | 'C' })),
              ...blocks.map((b, i) => ({ id: `b${i}`, kind: 'block' as const, from: addDays(createdAt, b.offset), to: addDays(createdAt, b.offset + b.length), reason: 'vacation' as const })),
            ],
          });
          const s = plan(state, createdAt);
          expect(s.weeks.length).toBeGreaterThan(0);
          expect(s.weeks[0]!.startDate).toBe(startOfWeek(createdAt));
          for (const [i, w] of s.weeks.entries()) {
            expect(w.sessions).toHaveLength(7);
            expect(w.startDate).toBe(addDays(s.weeks[0]!.startDate, 7 * i));
            for (const [d, x] of w.sessions.entries()) {
              expect(x.date).toBe(addDays(w.startDate, d));
              expect(Number.isFinite(x.distanceKm)).toBe(true);
              expect(x.distanceKm).toBeGreaterThanOrEqual(0);
              expect(x.distanceKm).toBeLessThanOrEqual(42.195);
              if (x.type === 'rest') expect(x.distanceKm).toBe(0);
              if (x.date < createdAt) expect(x.distanceKm).toBe(0);
            }
            const runs = w.sessions.filter((x) => x.distanceKm > 0 && x.type !== 'race').length;
            // The fixed pre-race pattern may add one short shakeout to the week before a mid-week race.
            const slack = i >= s.weeks.length - 2 ? 1 : 0;
            expect(runs).toBeLessThanOrEqual(athlete.daysPerWeek + slack);
          }
          const last = s.weeks[s.weeks.length - 1]!;
          expect(last.sessions.some((x) => x.raceEventId === 'goal')).toBe(true);
          expect(last.sessions.filter((x) => x.date > state.goal.date).every((x) => x.distanceKm === 0)).toBe(true);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('adds the fourth running day once the volume carries easy runs of the usual length', () => {
    // Three weeks of a 9 km easy run, a 6 km tempo and a 20 km long run.
    const log = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].flatMap((monday) =>
      [[1, 9], [3, 6], [4, 9], [6, 20]].map(([d, km]) => ({ id: `${monday}-${d}`, date: addDays(monday, d!), distanceKm: km! })),
    );
    const at = (peakWeeklyKm: number, weeklyKmRecent: number) =>
      plan(baseState({ baselineDate: '2026-11-30', log, athlete: { ...baseState().athlete, daysPerWeek: 4, weeklyKmRecent, longestRecentRunKm: 20, peakWeeklyKm } }), '2026-11-30').weeks[0]!;
    const runs = (w: Schedule['weeks'][number]) => w.sessions.filter((x) => x.distanceKm > 0);
    const low = at(39, 39);
    expect(runs(low)).toHaveLength(3);
    expect(low.targetKm).toBeCloseTo(39, -1);
    expect(low.sessions.filter((x) => x.type === 'easy').every((x) => x.distanceKm >= 8)).toBe(true);
    // The three runs are spread out: never on consecutive days.
    const days = low.sessions.flatMap((x, d) => (x.distanceKm > 0 ? [d] : []));
    expect(days.slice(1).every((d, i) => d - days[i]! >= 2)).toBe(true);
    expect(runs(at(46, 46))).toHaveLength(4);
  });
});
