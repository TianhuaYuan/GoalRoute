import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATA_MUTATED_EVENT,
  emitDataMutated,
  extractCurrentWeekSummary,
  getCurrentWeekRange,
  useDataMutatedListener,
  type DataMutatedDetail,
} from './dataBus';

function ListenerProbe({ onEvent }: { onEvent: (detail: DataMutatedDetail) => void }) {
  useDataMutatedListener(onEvent);
  return null;
}

afterEach(() => {
  cleanup();
});

describe('dataBus', () => {
  it('emits goalroute:data-mutated with source, goalId, and timestamp and delivers to listeners', () => {
    const received: DataMutatedDetail[] = [];
    render(createElement(ListenerProbe, { onEvent: (detail) => received.push(detail) }));

    act(() => {
      emitDataMutated('task_toggle', 'goal-1');
    });

    expect(received).toHaveLength(1);
    expect(received[0].source).toBe('task_toggle');
    expect(received[0].goalId).toBe('goal-1');
    expect(typeof received[0].at).toBe('number');
  });

  it('handles raw CustomEvent without detail payload from external modules', () => {
    const onEvent = vi.fn();
    const { unmount } = render(createElement(ListenerProbe, { onEvent }));

    act(() => {
      window.dispatchEvent(new CustomEvent(DATA_MUTATED_EVENT));
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(typeof onEvent.mock.calls[0][0].at).toBe('number');

    unmount();
    act(() => {
      emitDataMutated('after_unmount');
    });
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('prefers explicit currentWeekSummary when returned by global calendar endpoint', () => {
    const summary = extractCurrentWeekSummary(
      {
        currentWeekSummary: {
          weekStart: '2027-01-04',
          weekEnd: '2027-01-10',
          plannedMinutes: 420,
          capacityMinutes: 600,
          ratio: 0.7,
          byGoal: { g1: 240, g2: 180 },
        },
        weeklyPortfolioLoad: [
          {
            weekStart: '2027-01-04',
            totalPlannedMinutes: 999,
            totalCapacityMinutes: 600,
            ratio: 1.66,
            byGoal: { g1: 999 },
          },
        ],
      },
      new Date(2027, 0, 6),
    );

    expect(summary).toEqual({
      weekStart: '2027-01-04',
      weekEnd: '2027-01-10',
      plannedMinutes: 420,
      capacityMinutes: 600,
      ratio: 0.7,
      byGoal: { g1: 240, g2: 180 },
    });
  });

  it('falls back to matching current week Monday in weeklyPortfolioLoad when currentWeekSummary is absent', () => {
    // 2027-01-06 is Wednesday; Monday of that week is 2027-01-04
    const refDate = new Date(2027, 0, 6);
    expect(getCurrentWeekRange(refDate)).toEqual({
      weekStart: '2027-01-04',
      weekEnd: '2027-01-10',
      today: '2027-01-06',
    });

    const summary = extractCurrentWeekSummary(
      {
        weeklyPortfolioLoad: [
          {
            weekStart: '2026-12-28',
            totalPlannedMinutes: 300,
            totalCapacityMinutes: 540,
            ratio: 0.56,
            byGoal: { g1: 300 },
          },
          {
            weekStart: '2027-01-04',
            totalPlannedMinutes: 450,
            totalCapacityMinutes: 540,
            byGoal: { g1: 270, g2: 180 },
          },
        ],
      },
      refDate,
    );

    expect(summary).toEqual({
      weekStart: '2027-01-04',
      weekEnd: '2027-01-10',
      plannedMinutes: 450,
      capacityMinutes: 540,
      ratio: 0.83,
      byGoal: { g1: 270, g2: 180 },
    });
  });

  it('returns null when calendar is missing or contains no entry covering current week', () => {
    expect(extractCurrentWeekSummary(null)).toBeNull();
    expect(
      extractCurrentWeekSummary(
        {
          weeklyPortfolioLoad: [
            {
              weekStart: '2027-02-01',
              totalPlannedMinutes: 200,
              totalCapacityMinutes: 500,
              ratio: 0.4,
            },
          ],
        },
        new Date(2027, 0, 6),
      ),
    ).toBeNull();
  });
});
