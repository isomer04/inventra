import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { Page } from '../../models';

/** Asks for more than the server allows on purpose: it answers with its own maximum page size. */
const REQUESTED_PAGE_SIZE = 1000;

/**
 * Names are not unique. Sorting by name alone lets the database return equal names in a
 * different order for each page, so a row at a page edge could show up twice or not at all.
 */
const STABLE_SORT = 'name,id,asc';

/**
 * Loads every page of a list, for dropdowns that need all entries.
 *
 * The backend silently caps the page size at 200 (`max-page-size`), so a single request for
 * 1000 rows only ever returned the first 200.
 */
export function loadAllPages<T>(
  fetchPage: (params: { page: number; size: number; sort: string }) => Observable<Page<T>>
): Observable<T[]> {
  return fetchPage({ page: 0, size: REQUESTED_PAGE_SIZE, sort: STABLE_SORT }).pipe(
    expand(page =>
      page.number + 1 < page.totalPages
        ? fetchPage({ page: page.number + 1, size: page.size, sort: STABLE_SORT })
        : EMPTY
    ),
    reduce((all, page) => all.concat(page.content), [] as T[])
  );
}
