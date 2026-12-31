import { describe, expect, it } from 'vitest';
import { addDays } from '@/domain/dates';
import type { LocalDate } from '@/domain/dates';
import type { LogEntry, PlannerState } from '@/domain/types';
import { adherence } from './adherence';
import { plan } from './plan';

function baseState(partial: Partial<PlannerState> = {}): PlannerState {
  return {
    version: 2,
    createdAt: '2026-08-31',
    athlete: { weeklyKmRecent: 40, longestRecentRunKm: 16, daysPerWeek: 5, longRunDay: 6, peakWeeklyKm: 75, referenceRace: { distanceKm: 10, timeSec: 48 * 60 } },
    goal: { date: '2027-03-14', distanceKm: 42.195 },
    events: [],
    log: [],
    prefs: { units: 'km' },
    ...partial,
  };
}

const run = (date: LocalDate, distanceKm: number): LogEntry => ({ id: date, date, distanceKm });

/**
 * Live through `weeks` weeks from the plan's creation, logging every planned run
 * except those `skip` returns, and return the log and the Monday reached.
 */
function follow(state: PlannerState, weeks: number, skip: (weekIndex: number, date: LocalDate, type: string) => boolean = () => false) {
  const log: LogEntry[] = [...state.log];
  let monday = '2026-08-31';
  const planned: number[] = [];
  for (let k = 0; k < weeks; k++) {
    const week = plan({ ...state, log: [...log] }, monday).weeks[0]!;
    planned.push(week.targetKm);
    for (const s of week.sessions) {
      if (s.distanceKm > 0 && !skip(k, s.date, s.type)) log.push(run(s.date, s.distanceKm));
    }
    monday = addDays(monday, 7);
  }
  return { log, monday, planned };
}

describe('adherence', () => {
  it('is empty in the week the plan was created and before the baseline', () => {
    expect(adherence(baseState(), '2026-09-02')).toEqual([]);
    const rebaselined = baseState({ baselineDate: '2026-09-14', log: follow(baseState(), 3).log });
    expect(adherence(rebaselined, '2026-09-21').map((w) => w.startDate)).toEqual(['2026-09-14']);
  });

  it('matches planned and logged volume week by week when the plan is followed, through a step-back week', () => {
    const { log, monday } = follow(baseState(), 5);
    const out = adherence(baseState({ log }), monday);
    expect(out.map((w) => w.startDate)).toEqual(['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28']);
    // Week 4 (21 Sep) is a step-back week: it counts as planned, not as running less.
    expect(plan(baseState({ log: log.filter((e) => e.date < '2026-09-21') }), '2026-09-21').weeks[0]!.isStepBack).toBe(true);
    for (const w of out) {
      expect(w.plannedKm).toBeGreaterThan(0);
      expect(w.loggedKm).toBe(w.plannedKm);
    }
  });

  it('counts a blocked week as planned at its reduced volume, and the weeks after it as met', () => {
    const block = { id: 'v', kind: 'block' as const, from: '2026-09-28', to: '2026-10-04', reason: 'vacation' as const };
    const state = baseState({ events: [block] });
    const { log, monday } = follow(state, 8);
    const out = adherence(baseState({ events: [block], log }), monday);
    expect(out.map((w) => w.startDate)).toEqual(['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19']);
    expect(out[0]).toMatchObject({ plannedKm: 0, loggedKm: 0 });
    for (const w of out.slice(1)) expect(w.loggedKm).toBe(w.plannedKm);
  });

  it('shows a skipped long run as a shortfall in its week only; the lowered plan after it counts as met', () => {
    const state = baseState();
    const skipLong = (k: number, _d: LocalDate, type: string) => k === 2 && type === 'long';
    const { log, monday, planned } = follow(state, 6, skipLong);
    const perfect = follow(state, 6).planned;
    // The plan did adapt: the weeks after the miss ask for less than they would have.
    expect(planned[3]).toBeLessThan(perfect[3]!);
    const out = adherence(baseState({ log }), monday);
    expect(out.map((w) => w.startDate)).toEqual(['2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05']);
    const missed = out[0]!;
    expect(missed.plannedKm).toBe(planned[2]);
    expect(missed.loggedKm).toBeLessThan(missed.plannedKm * 0.7);
    for (const w of out.slice(1)) expect(w.loggedKm).toBe(w.plannedKm);
    // The week after, the miss has left the window and the recent weeks are all met.
    const later = adherence(baseState({ log: follow(state, 7, skipLong).log }), addDays(monday, 7));
    expect(later.map((w) => w.startDate)).toEqual(['2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12']);
    for (const w of later) expect(w.loggedKm).toBe(w.plannedKm);
  });

  it('takes the plan as it stood on Monday: runs logged during the week change what was run, not what was planned', () => {
    const { log, monday } = follow(baseState(), 2);
    const before = adherence(baseState({ log }), monday);
    // An extra run on the rest day of the second week would have made that week's adapted plan drop an easy run.
    const extra = run('2026-09-07', 6);
    const after = adherence(baseState({ log: [...log, extra] }), monday);
    expect(before.map((w) => w.startDate)).toEqual(['2026-08-31', '2026-09-07']);
    expect(after[1]!.plannedKm).toBe(before[1]!.plannedKm);
    expect(after[1]!.loggedKm).toBe(before[1]!.loggedKm + 6);
  });

  it('pro-rates the week the plan was created in and ignores runs logged before the plan existed', () => {
    const state = baseState({ createdAt: '2026-09-02' }); // a Wednesday
    const first = plan(state, '2026-09-02').weeks[0]!;
    const log = [run('2026-08-31', 12), ...first.sessions.filter((s) => s.distanceKm > 0).map((s) => run(s.date, s.distanceKm))];
    const out = adherence(baseState({ createdAt: '2026-09-02', log }), '2026-09-07');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ startDate: '2026-08-31', plannedKm: first.targetKm, loggedKm: first.targetKm });
    expect(first.targetKm).toBeLessThan(plan(baseState(), '2026-08-31').weeks[0]!.targetKm);
  });

  it('skipped entries do not count as distance', () => {
    const { log, monday } = follow(baseState(), 2);
    const out = adherence(baseState({ log: [...log, { id: 's', date: '2026-09-07', distanceKm: 10, skipped: true }] }), monday);
    expect(out[1]!.loggedKm).toBe(log.filter((e) => e.date >= '2026-09-07').reduce((a, e) => a + e.distanceKm, 0));
  });

  it('returns nothing for weeks after the goal race', () => {
    const state = baseState({ goal: { date: '2026-09-13', distanceKm: 10 } });
    expect(adherence(state, '2026-09-28').map((w) => w.startDate)).toEqual(['2026-08-31', '2026-09-07']);
  });
});
