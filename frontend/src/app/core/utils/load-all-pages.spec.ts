import { firstValueFrom, of } from 'rxjs';
import { Page } from '../../models';
import { loadAllPages } from './load-all-pages';

describe('loadAllPages', () => {
  /** Answers like the backend: never more than 200 rows per page. */
  function server(total: number) {
    return vi.fn(({ page, size }: { page: number; size: number }) => {
      const pageSize = Math.min(size, 200);
      const rows = Array.from({ length: total }, (_, i) => i);
      const result: Page<number> = {
        content: rows.slice(page * pageSize, (page + 1) * pageSize),
        number: page,
        size: pageSize,
        totalElements: total,
        totalPages: Math.ceil(total / pageSize),
      };
      return of(result);
    });
  }

  it('returns every row when the server caps the page size', async () => {
    const fetchPage = server(450);

    const rows = await firstValueFrom(loadAllPages(fetchPage));

    expect(rows).toEqual(Array.from({ length: 450 }, (_, i) => i));
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('asks for every page in an order that has no ties', async () => {
    const fetchPage = server(450);

    await firstValueFrom(loadAllPages(fetchPage));

    const sorts = fetchPage.mock.calls.map(([params]) => (params as { sort?: string }).sort);
    expect(sorts).toEqual(['name,id,asc', 'name,id,asc', 'name,id,asc']);
  });

  it('makes one request when everything fits, or when there is nothing', async () => {
    const fits = server(5);
    const empty = server(0);

    expect(await firstValueFrom(loadAllPages(fits))).toHaveLength(5);
    expect(await firstValueFrom(loadAllPages(empty))).toEqual([]);
    expect(fits).toHaveBeenCalledTimes(1);
    expect(empty).toHaveBeenCalledTimes(1);
  });
});
