/**
 * Date helpers for API query parameters.
 *
 * List endpoints (/orders, /inventory/movements) take full ISO date-times. Report endpoints
 * take plain dates and group by UTC day.
 */

/** Start of a local calendar day, from an `<input type="date">` value, as an ISO date-time. */
export function startOfDay(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString();
}

/** Last millisecond of a local calendar day, from an `<input type="date">` value. */
export function endOfDay(date: string): string {
  return new Date(`${date}T23:59:59.999`).toISOString();
}

/** Date as YYYY-MM-DD in UTC, which is how the report endpoints define a day. */
export function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The last 30 days up to today, for reports that need a date range before the user picks one. */
export function lastThirtyDays(today = new Date()): { startDate: string; endDate: string } {
  const start = new Date(today);
  start.setDate(today.getDate() - 30);
  return { startDate: utcDate(start), endDate: utcDate(today) };
}
