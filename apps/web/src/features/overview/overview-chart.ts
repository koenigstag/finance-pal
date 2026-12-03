// The overview's two charts: the period a column at a time, or how it divides between categories.
export type OverviewChart = 'columns' | 'pie';

const STORAGE_KEY = 'ft.overviewChart';

// Remembers which of them the overview opens on. A convenience only: storage can be unavailable
// (private mode, blocked site data), and then it opens on the columns.
export function readOverviewChart(): OverviewChart {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'pie' ? 'pie' : 'columns';
  } catch {
    return 'columns';
  }
}

export function writeOverviewChart(chart: OverviewChart): void {
  try {
    localStorage.setItem(STORAGE_KEY, chart);
  } catch {
    // Not worth surfacing.
  }
}
