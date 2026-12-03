import { useQuery } from '@tanstack/react-query';
import type { ClientInferResponseBody } from '@ts-rest/core';
import { endOfDay } from 'date-fns';
import type { overviewContract } from '@ft/shared-contracts';
import { periodBounds, periodKey, type Period } from '@/features/period/period';
import { api, unwrap } from '@/lib/api/client';
import { deviceTimezone } from '@/lib/dates';
import { queryKeys } from '@/lib/query-keys';

export type OverviewDays = ClientInferResponseBody<typeof overviewContract.days, 200>['days'];

// All time, to an API that wants bounds: from before anything could have been recorded.
const EARLIEST = new Date(0).toISOString();

/**
 * What was spent and received each day of a period: its bounds and its days as this device's
 * calendar has them, as the transactions list has them too. All time runs to the end of today —
 * only what has happened counts here, so nothing after it would.
 */
export function useOverviewDays(groupId: string, period: Period) {
  return useQuery({
    queryKey: queryKeys.overviewDays(groupId, periodKey(period)),
    queryFn: () =>
      unwrap(
        api.overview.days({
          params: { groupId },
          query: { ...overviewBounds(period), timezone: deviceTimezone() },
        }),
        200,
      ).then((body) => body.days),
  });
}

function overviewBounds(period: Period): { dateFrom: string; dateTo: string } {
  const { dateFrom = EARLIEST, dateTo = endOfDay(new Date()).toISOString() } = periodBounds(period);
  return { dateFrom, dateTo };
}
