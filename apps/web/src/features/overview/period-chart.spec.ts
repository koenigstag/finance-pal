import { describe, expect, it } from 'vitest';
import type { OverviewColumn } from './overview-model';
import { axisLabels } from './period-chart';

const column = (index: number, start: string): OverviewColumn => ({ index, start, total: '0.00', parts: [] });
// Columns this far apart, in pixels: as a chart on a phone lays them out.
const spaced = (slot: number) => (index: number) => 30 + slot * (index - 0.5);

describe('axisLabels', () => {
  const october = Array.from({ length: 31 }, (_, offset) => column(offset + 1, `2026-10-${String(offset + 1).padStart(2, '0')}`));

  it("labels a month's 1st, 5th, 10th… and today, which the label beside it gives way to", () => {
    const labels = axisLabels(october, 'day', 11, spaced(9), 'en-GB').map((label) => label.text);
    expect(labels).toEqual(['1', '5', '11', '15', '20', '25', '30']);
  });

  it('labels every month of a year that fits, and the year itself where they run into another', () => {
    const year = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((month, offset) =>
      column(offset + 1, `2026-${month}-01`),
    );
    expect(axisLabels(year, 'month', null, spaced(40), 'en-GB').map((label) => label.text)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sept',
      'Oct',
      'Nov',
      'Dec',
    ]);

    const across = [column(1, '2025-12-01'), column(2, '2026-01-01'), column(3, '2026-02-01')];
    expect(axisLabels(across, 'month', null, spaced(40), 'en-GB').map((label) => label.text)).toEqual(['Dec', '2026', 'Feb']);
  });
});
