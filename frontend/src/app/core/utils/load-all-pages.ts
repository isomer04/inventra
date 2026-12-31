import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { Page } from '../../models';

/** Asks for more than the server allows on purpose: it answers with its own maximum page size. */
const REQUESTED_PAGE_SIZE = 1000;

/**
 * Loads every page of a list, for dropdowns that need all entries.
 *
 * The backend silently caps the page size at 200 (`max-page-size`), so a single request for
 * 1000 rows only ever returned the first 200.
 */
export function loadAllPages<T>(
  fetchPage: (params: { page: number; size: number }) => Observable<Page<T>>
): Observable<T[]> {
  return fetchPage({ page: 0, size: REQUESTED_PAGE_SIZE }).pipe(
    expand(page =>
      page.number + 1 < page.totalPages
        ? fetchPage({ page: page.number + 1, size: page.size })
        : EMPTY
    ),
    reduce((all, page) => all.concat(page.content), [] as T[])
  );
}
