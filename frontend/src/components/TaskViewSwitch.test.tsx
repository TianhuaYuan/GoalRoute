import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { TaskViewSwitch } from './TaskViewSwitch';

afterEach(cleanup);

function Probe() {
  const location = useLocation();
  return <span data-testid="loc">{`${location.pathname}${location.search}`}</span>;
}

describe('TaskViewSwitch', () => {
  it('从列表切到看板时保留筛选条件（query 不丢）', async () => {
    render(
      <MemoryRouter initialEntries={['/goals/g1/tasks?status=TODO&priority=%E9%AB%98']}>
        <Routes>
          <Route
            path="/goals/:goalId/tasks"
            element={
              <>
                <TaskViewSwitch goalId="g1" current="list" />
                <Probe />
              </>
            }
          />
          <Route path="/goals/:goalId/board" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText('看板'));

    await waitFor(() =>
      expect(screen.getByTestId('loc').textContent).toBe('/goals/g1/board?status=TODO&priority=%E9%AB%98'),
    );
  });

  it('从看板切回列表同样保留筛选条件', async () => {
    render(
      <MemoryRouter initialEntries={['/goals/g1/board?status=BLOCKED']}>
        <Routes>
          <Route
            path="/goals/:goalId/board"
            element={
              <>
                <TaskViewSwitch goalId="g1" current="board" />
                <Probe />
              </>
            }
          />
          <Route path="/goals/:goalId/tasks" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText('列表'));

    await waitFor(() =>
      expect(screen.getByTestId('loc').textContent).toBe('/goals/g1/tasks?status=BLOCKED'),
    );
  });
});
