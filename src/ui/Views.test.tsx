import { beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { App } from './App';
import { addEvent, createPlan, initStore, logRun, removeEvent, removeLog, resetPlan, schedule, state, todayDate, updateAthlete, updateGoal } from '@/store/state';
import { navigate } from './router';
import { memoryStorage } from '@/test/memoryStorage';

const storage = memoryStorage();

const athlete = { weeklyKmRecent: 40, longestRecentRunKm: 16, daysPerWeek: 5, longRunDay: 6 as const, peakWeeklyKm: 75, referenceRace: { distanceKm: 10, timeSec: 2880 } };

async function type(el: Element, value: string) {
  await act(async () => {
    fireEvent.input(el, { target: { value } });
    fireEvent.change(el, { target: { value } });
  });
}

describe('views', () => {
  beforeEach(() => {
    cleanup();
    storage.data.clear();
    todayDate.value = '2026-11-06';
    resetPlan();
    initStore(storage);
    createPlan(athlete, { date: '2027-03-14', distanceKm: 42.195, targetTimeSec: 13500 });
  });

  it('log view lists entries and opens the editor', async () => {
    const id = logRun({ date: '2026-11-04', distanceKm: 9, durationSec: 3000, rpe: 5, note: 'windy' });
    logRun({ date: '2026-11-05', distanceKm: 0, skipped: true });
    navigate('log');
    render(<App />);
    expect(screen.getByText(/2 runs|1 runs/)).toBeTruthy();
    expect(screen.getByText(/windy/)).toBeTruthy();
    expect(screen.getByText(/RPE 5 \(somewhat hard\)/)).toBeTruthy();
    // 9 km in 50:00 is shown with its average pace.
    expect(screen.getByText(/50:00 · 5:33 \/km/)).toBeTruthy();
    expect(screen.getByText('Skipped')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getAllByText('Edit')[0]!);
    });
    const dialog = await waitFor(() => document.querySelector('dialog')!);
    await act(async () => {
      fireEvent.click(dialog.querySelector('button.danger')!);
    });
    // Entries are listed newest first, so the skipped 5 Nov entry was deleted.
    await waitFor(() => expect(state.value!.log).toHaveLength(1));
    expect(state.value!.log[0]!.id).toBe(id);
    removeLog('nope');
    expect(state.value!.log).toHaveLength(1);
    // Add a run for an arbitrary date.
    await act(async () => {
      fireEvent.click(screen.getByText('+ Log a run'));
    });
    const d2 = await waitFor(() => document.querySelector('dialog')!);
    await type(d2.querySelector('input[type=number]')!, '12');
    await act(async () => {
      fireEvent.submit(d2.querySelector('form')!);
    });
    await waitFor(() => expect(state.value!.log).toHaveLength(2));
  });

  it('events view adds and removes races, blocks and availability', async () => {
    navigate('events');
    render(<App />);
    // Race form is the default tab.
    await type(document.querySelector('input[type=date]')!, '2027-01-24');
    await type(document.querySelector('input[type=text]')!, 'Winter Half');
    await act(async () => {
      fireEvent.click(screen.getByText('Add race'));
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(1));
    expect(state.value!.events[0]).toMatchObject({ kind: 'race', date: '2027-01-24', name: 'Winter Half' });

    // Custom distance: pick "Custom…" and type 6 km.
    await type(document.querySelector('input[type=date]')!, '2027-02-07');
    await type(screen.getByLabelText('Tune-up race distance'), 'custom');
    await type(screen.getByLabelText('Tune-up race distance in km'), '6');
    await act(async () => {
      fireEvent.click(screen.getByText('Add race'));
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(2));
    expect(state.value!.events[1]).toMatchObject({ kind: 'race', date: '2027-02-07', distanceKm: 6 });
    expect(screen.getByText(/6 km race/)).toBeTruthy();
    // An empty custom distance is rejected.
    await type(document.querySelector('input[type=date]')!, '2027-02-14');
    await type(screen.getByLabelText('Tune-up race distance in km'), '');
    await act(async () => {
      fireEvent.click(screen.getByText('Add race'));
    });
    expect(screen.getByText('Enter the race distance in km.')).toBeTruthy();
    await type(screen.getByLabelText('Tune-up race distance'), '10');

    // Past dates are rejected: a race already run is logged as a run.
    await type(document.querySelector('input[type=date]')!, '2026-11-05');
    await act(async () => {
      fireEvent.click(screen.getByText('Add race'));
    });
    expect(screen.getByText(/Log it as a run instead/)).toBeTruthy();
    // A planned race that has passed shows its logged result and can set the paces.
    todayDate.value = '2027-02-01';
    logRun({ date: '2027-01-24', distanceKm: 21.0975, durationSec: 6000 });
    await waitFor(() => expect(screen.getByText(/Result: 21.1 km in 1:40:00/)).toBeTruthy()); // the logged run, not the race's nominal distance
    await act(async () => {
      fireEvent.click(screen.getByText('Use for paces'));
    });
    await waitFor(() => expect(state.value!.athlete.referenceRace).toEqual({ distanceKm: 10, timeSec: 6000 }));
    expect(screen.getByText(/used for your paces/)).toBeTruthy();
    todayDate.value = '2026-11-06';
    await type(document.querySelector('input[type=date]')!, '2027-02-07');

    // Block form.
    await act(async () => {
      fireEvent.click(screen.getByText('Break / injury'));
    });
    const dates = document.querySelectorAll('input[type=date]');
    await type(dates[0]!, '2026-12-24');
    await type(dates[1]!, '2026-12-28');
    await act(async () => {
      fireEvent.click(screen.getByText('Block these days'));
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(3));
    expect(state.value!.events[2]).toMatchObject({ kind: 'block', from: '2026-12-24', to: '2026-12-28', reason: 'vacation' });

    // Availability form: defaults to every day of the week that is not blocked.
    await act(async () => {
      fireEvent.click(screen.getByText('Week availability'));
    });
    await act(async () => {
      fireEvent.click(screen.getByText('Save availability'));
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(4));
    expect(state.value!.events[3]).toMatchObject({ kind: 'availability', weekOf: '2026-11-02', days: [0, 1, 2, 3, 4, 5, 6] });
    // Picking the week of the vacation block (Thu 24 – Mon 28 Dec) leaves only Mon–Wed ticked.
    await type(document.querySelector('input[type=date]')!, '2026-12-23');
    await act(async () => {
      fireEvent.click(screen.getByText('Save availability'));
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(5));
    expect(state.value!.events[4]).toMatchObject({ kind: 'availability', weekOf: '2026-12-21', days: [0, 1, 2] });
    await type(document.querySelector('input[type=date]')!, '2026-11-04');
    await waitFor(() => expect((screen.getByLabelText('Sun') as HTMLInputElement).checked).toBe(true));
    // Saving again for the same week replaces it.
    await act(async () => {
      fireEvent.click(screen.getByText('Save availability'));
    });
    await waitFor(() => expect(state.value!.events.filter((e) => e.kind === 'availability' && e.weekOf === '2026-11-02')).toHaveLength(1));

    expect(screen.getByText(/Winter Half/)).toBeTruthy();
    expect(screen.getByText(/Vacation/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getAllByText('Remove')[0]!);
    });
    await waitFor(() => expect(state.value!.events).toHaveLength(4));
  });

  it('plan health measures the last weeks against what the plan asked for', async () => {
    // Live through four completed weeks, logging exactly what was planned.
    // One of them is a step-back week, unless a skipped week already unloaded the body (ADR 0022).
    const mondays = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'];
    const live = (skipWeek?: string) => {
      let stepBacks = 0;
      for (const monday of mondays) {
        todayDate.value = monday;
        const week = schedule.value!.weeks[0]!;
        if (week.isStepBack) stepBacks++;
        if (monday === skipWeek) continue;
        for (const x of week.sessions) if (x.distanceKm > 0) logRun({ date: x.date, distanceKm: x.distanceKm });
      }
      expect(stepBacks).toBe(skipWeek ? 0 : 1);
      todayDate.value = '2026-12-07';
    };
    live();
    navigate('week');
    render(<App />);
    expect(screen.getByText(/Last 4 weeks: 100 % of planned volume/)).toBeTruthy();
    expect(screen.getByText(/On track/)).toBeTruthy();

    // A week with nothing logged is a shortfall in that week only. The plan is lowered for the
    // weeks after it, and following that lowered plan counts as met, so the card reads about 70 %.
    cleanup();
    for (const e of state.value!.log) removeLog(e.id);
    live('2026-11-16');
    render(<App />);
    const card = screen.getByText(/Last 4 weeks:/).closest('.alert')!;
    expect(card.textContent).toMatch(/Last 4 weeks: (6|7)\d % of planned volume/);
    expect(card.textContent).toContain('A few sessions slipped');
  });

  it('settings accept a custom goal and reference distance', async () => {
    navigate('settings');
    render(<App />);
    const goalForm = document.querySelectorAll('form')[0]!;
    await type(screen.getByLabelText('Race distance'), 'custom');
    await type(screen.getByLabelText('Race distance in km'), '50');
    await act(async () => {
      fireEvent.submit(goalForm);
    });
    await waitFor(() => expect(state.value!.goal.distanceKm).toBe(50));
    // The select shows "Custom…" for a non-preset distance after remount.
    expect((screen.getByLabelText('Race distance') as HTMLSelectElement).value).toBe('custom');
    const athleteForm = document.querySelectorAll('form')[1]!;
    await type(screen.getByLabelText('Reference race distance'), 'custom');
    await type(screen.getByLabelText('Reference race distance in km'), '6');
    await type(athleteForm.querySelectorAll('input[type=text]')[0]!, '28:30');
    await act(async () => {
      fireEvent.submit(athleteForm);
    });
    await waitFor(() => expect(state.value!.athlete.referenceRace).toEqual({ distanceKm: 6, timeSec: 1710 }));
  });

  it('settings view edits goal and athlete and exports', async () => {
    navigate('settings');
    render(<App />);
    expect(screen.getByText('Training paces')).toBeTruthy();
    const forms = document.querySelectorAll('form');
    const goalForm = forms[0]!;
    await type(goalForm.querySelector('input[type=date]')!, '2027-04-11');
    await act(async () => {
      fireEvent.submit(goalForm);
    });
    await waitFor(() => expect(state.value!.goal.date).toBe('2027-04-11'));
    expect(schedule.value!.weeks).toHaveLength(23);

    const athleteForm = document.querySelectorAll('form')[1]!;
    await type(athleteForm.querySelector('input[type=number]')!, '55');
    await act(async () => {
      fireEvent.click(athleteForm.querySelector('input[type=checkbox]')!);
    });
    await act(async () => {
      fireEvent.submit(athleteForm);
    });
    await waitFor(() => expect(state.value!.athlete.weeklyKmRecent).toBe(55));
    expect(state.value!.baselineDate).toBe('2026-11-06');

    // Invalid input shows an error (the form remounts after a save, so re-query it).
    const athleteForm2 = document.querySelectorAll('form')[1]!;
    await type(athleteForm2.querySelectorAll('input[type=text]')[0]!, 'garbage');
    await act(async () => {
      fireEvent.submit(athleteForm2);
    });
    expect(screen.getByText(/Reference race time/)).toBeTruthy();

    // Export buttons do not throw (URL.createObjectURL is stubbed).
    const urls: string[] = [];
    URL.createObjectURL = () => {
      urls.push('blob:x');
      return 'blob:x';
    };
    URL.revokeObjectURL = () => {};
    await act(async () => {
      fireEvent.click(screen.getByText('Export backup (JSON)'));
      fireEvent.click(screen.getByText('Export calendar (.ics)'));
    });
    expect(urls).toHaveLength(2);

    // Reset with confirmation.
    await act(async () => {
      fireEvent.click(screen.getByText('Delete plan and start over'));
    });
    await act(async () => {
      fireEvent.click(screen.getByText('Yes, delete'));
    });
    await waitFor(() => expect(state.value).toBeNull());
    expect(screen.getByText('Plan your race')).toBeTruthy();
  });

  it('store actions update and remove', () => {
    updateGoal({ date: '2027-05-02', distanceKm: 42.195 });
    expect(state.value!.goal.date).toBe('2027-05-02');
    updateAthlete({ ...athlete, daysPerWeek: 4 }, false);
    expect(state.value!.athlete.daysPerWeek).toBe(4);
    expect(state.value!.baselineDate).toBeUndefined();
    const id = addEvent({ kind: 'block', from: '2026-12-01', to: '2026-12-02', reason: 'illness' });
    expect(state.value!.events).toHaveLength(1);
    removeEvent(id);
    expect(state.value!.events).toHaveLength(0);
  });

  it('plan overview jumps to a week', async () => {
    navigate('plan');
    render(<App />);
    const rows = document.querySelectorAll('table.weeks tbody tr');
    await act(async () => {
      fireEvent.click(rows[4]!);
    });
    await waitFor(() => expect(screen.getByText('Week 5 of 19')).toBeTruthy());
  });
});
