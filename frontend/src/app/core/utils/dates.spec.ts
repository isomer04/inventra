import { endOfDay, lastThirtyDays, startOfDay, utcDate } from './dates';

describe('date helpers', () => {
  it('turns a picked day into the full local day as ISO date-times', () => {
    const start = startOfDay('2026-01-31');
    const end = endOfDay('2026-01-31');

    // The list endpoints reject a bare 'YYYY-MM-DD', so a time and a zone are required.
    expect(start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(start)).toEqual(new Date(2026, 0, 31, 0, 0, 0, 0));
    expect(new Date(end)).toEqual(new Date(2026, 0, 31, 23, 59, 59, 999));
  });

  it('formats UTC dates and the default report range', () => {
    const today = new Date('2026-03-15T12:00:00Z');

    expect(utcDate(today)).toBe('2026-03-15');
    expect(lastThirtyDays(today)).toEqual({ startDate: '2026-02-13', endDate: '2026-03-15' });
  });
});
