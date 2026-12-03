import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useProfile } from '@/features/profile/queries';
import { parseMonthParam, toMonthParam } from '@/lib/dates';
import { useSwipeTrack } from '@/lib/swipe';
import { useStores } from '@/stores/stores-context';
import { parsePeriodParam, periodKey, shiftPeriod, toPeriodParam, withPeriodParams, type Period } from './period';

/**
 * The period a page that goes a period at a time is on — the transactions and the overview, which
 * share it — with a way to choose another and the strip of panels that swipes through them.
 *
 * The URL says which (see withPeriodParams), so a reload or the back button keeps it. A link
 * without one — "show transactions" from an account, say — opens on the month the pages that go a
 * month at a time were last on, as they all do; the tabs carry a period other than a month along
 * (see MonthStore), so the transactions and the overview move together whatever they are on.
 *
 * The strip holds the period on screen and the ones either side of it, loaded and waiting just out
 * of sight, in the order they happened: dragging it left brings the one after into view and
 * dragging it right the one before — the same way round as the arrows either side of the period's
 * name, which step to a neighbour already on the strip and so have nothing to wait for. Always
 * resting on the middle of three: a move shifts which periods those are, rather than running off
 * the end of a strip, so there is no first or last to stop at. All time is the one period with
 * nothing either side: a strip of one, that only gives.
 */
export function usePagePeriod() {
  const { month: shared } = useStores();
  const profile = useProfile();
  const weekStartsOn = profile.data?.startDayOfWeek ?? 1;
  const [params, setParams] = useSearchParams();
  const periodParam = params.get('period');
  const monthKey = toMonthParam(parseMonthParam(params.get('month') ?? shared.month));
  const period = useMemo(
    () => parsePeriodParam(periodParam, monthKey, weekStartsOn),
    [periodParam, monthKey, weekStartsOn],
  );
  const key = periodKey(period);

  useEffect(() => {
    if (period.kind === 'month') {
      shared.showPeriod(null, monthKey);
      return;
    }
    // The budget opens on a month this period has days in: the one it was on if it does, otherwise
    // the one the period starts in. All time has them all, so it stays where it is.
    const overlaps =
      period.kind === 'all' ||
      (shared.month !== null && period.from.slice(0, 7) <= shared.month && shared.month <= period.to.slice(0, 7));
    shared.showPeriod(toPeriodParam(period), overlaps ? null : period.from.slice(0, 7));
    // The key stands for the period: a new object for the same days changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, key, monthKey]);

  // Replaces the entry rather than adding one: going back leaves the page, not the period.
  const setPeriod = (next: Period) => setParams((current) => withPeriodParams(current, next), { replace: true });

  const allTime = period.kind === 'all';
  const strip = useSwipeTrack({
    count: allTime ? 1 : 3,
    index: allTime ? 0 : 1,
    position: key,
    onCommit: (delta) => setPeriod(shiftPeriod(period, delta)),
  });
  const periods = useMemo(
    () => (period.kind === 'all' ? [period] : [-1, 0, 1].map((delta) => shiftPeriod(period, delta))),
    // The key stands for the period, as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  // Which of the panels is the period on screen.
  const onScreen = allTime ? 0 : 1;
  // The period the strip is nearest rather than the one the URL still holds, so its name changes as
  // a half-finished drag passes the halfway mark and not a moment after it lands.
  const shown = periods[onScreen + strip.showing] ?? period;

  return { period, key, setPeriod, weekStartsOn, strip, periods, onScreen, shown };
}
