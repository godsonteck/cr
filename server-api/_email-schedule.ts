export type EmailRecurrence = 'none' | 'weekly' | 'monthly';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizeRecurrence(value: unknown): EmailRecurrence {
  return value === 'weekly' || value === 'monthly' ? value : 'none';
}

function addMonthsClampedUtc(anchor: Date, monthsToAdd: number, anchorDay: number): Date {
  const target = new Date(Date.UTC(
    anchor.getUTCFullYear(),
    anchor.getUTCMonth() + monthsToAdd,
    1,
    anchor.getUTCHours(),
    anchor.getUTCMinutes(),
    anchor.getUTCSeconds(),
    anchor.getUTCMilliseconds(),
  ));
  const lastDayOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(anchorDay, lastDayOfMonth));
  return target;
}

/**
 * The next occurrence after a run happens, keeping monthly campaigns anchored
 * to the original day of the month (for example the 31st stays the 31st in
 * months that have one, and the last day in shorter months).
 */
export function computeNextScheduledAt(
  currentRunAt: Date,
  recurrence: EmailRecurrence,
  anchorAt: Date = currentRunAt,
): Date | null {
  if (recurrence === 'weekly') return new Date(currentRunAt.getTime() + WEEK_MS);
  if (recurrence === 'monthly') return addMonthsClampedUtc(currentRunAt, 1, anchorAt.getUTCDate());
  return null;
}

/**
 * First occurrence strictly after `now` for a recurring schedule. Used when a
 * paused campaign is resumed so it does not immediately fire a backlog.
 */
export function computeNextRunAfter(
  now: Date,
  recurrence: EmailRecurrence,
  anchorAt: Date,
): Date | null {
  if (recurrence === 'none') return null;

  if (recurrence === 'weekly') {
    const diff = now.getTime() - anchorAt.getTime();
    const steps = diff < 0 ? 0 : Math.floor(diff / WEEK_MS) + 1;
    return new Date(anchorAt.getTime() + steps * WEEK_MS);
  }

  if (anchorAt.getTime() > now.getTime()) return new Date(anchorAt.getTime());

  const anchorDay = anchorAt.getUTCDate();
  const monthDiff = (now.getUTCFullYear() - anchorAt.getUTCFullYear()) * 12
    + (now.getUTCMonth() - anchorAt.getUTCMonth());
  let step = Math.max(0, monthDiff - 1);
  let candidate = addMonthsClampedUtc(anchorAt, step, anchorDay);
  while (candidate.getTime() <= now.getTime()) {
    step += 1;
    candidate = addMonthsClampedUtc(anchorAt, step, anchorDay);
  }
  return candidate;
}
