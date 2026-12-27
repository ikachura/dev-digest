import { z } from 'zod';
import { MAX_PERIOD_MS } from '../agent-performance/constants.js';

const FIRST_MOMENT = Date.parse('0001-01-01T00:00:00Z');

/**
 * An ISO moment with an offset. Limited to the years 1..9999: Postgres rejects what
 * `Date` makes of the years around 0 and 10000, which would be a 500.
 */
const Moment = z
  .string()
  .datetime({ offset: true })
  .transform((s) => new Date(s))
  .refine((d) => d.getTime() >= FIRST_MOMENT && d.getTime() < Date.UTC(10_000, 0), {
    message: 'Must be a date from year 1 to 9999',
  });

/**
 * Query of every view with a period: nothing, `period`, or `from` with `to`. What nothing
 * means is up to the route.
 */
export const PeriodQuery = z
  .object({ period: z.enum(['1d', '30d']).optional(), from: Moment.optional(), to: Moment.optional() })
  .superRefine(({ period, from, to }, ctx) => {
    const reject = (field: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    if (!from && !to) return;
    if (period) return reject('period', 'Use either period or from and to');
    if (!from) return reject('from', 'from is required with to');
    if (!to) return reject('to', 'to is required with from');
    const length = to.getTime() - from.getTime();
    if (length <= 0) return reject('from', 'from must be before to');
    if (length > MAX_PERIOD_MS) return reject('to', 'The range must not be longer than 367 days');
  });
