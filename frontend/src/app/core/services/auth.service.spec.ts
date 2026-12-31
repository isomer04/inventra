import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { UserRole, UserStatus } from '../../models';

/**
 * AuthService unit tests.
 *
 * Covers the security-critical paths:
 *   - token storage (sessionStorage, not localStorage)
 *   - isAuthenticated() with valid / expired / absent tokens
 *   - hasRole() / hasAnyRole() RBAC checks
 *   - clearTokens() on logout
 */
describe('AuthService', () => {
  // A minimal valid JWT payload (exp far in the future)
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp   = Math.floor(Date.now() / 1000) - 3600;

  function makeJwt(payload: object): string {
    const header  = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body    = btoa(JSON.stringify(payload)).replace(/=/g, '');
    return `${header}.${body}.fakesig`;
  }

  const validPayload = {
    sub: 'user-123',
    tenantId: 'tenant-abc',
    tenantSlug: 'acme',
    roles: [UserRole.ADMIN],
    iat: Math.floor(Date.now() / 1000),
    exp: futureExp,
    iss: 'inventra-api',
    aud: ['inventra-frontend'],
  };

  /**
   * Configure a fresh TestBed and return a freshly-constructed AuthService.
   * Use this when a test relies on the service constructor reading a token
   * out of sessionStorage at instantiation time.
   *
   * The router is configured with a wildcard '/login' route so that
   * AuthService.logout()'s router.navigate(['/login']) does not raise
   * NG04002 (no matching route) as an unhandled rejection.
   */
  function bootstrap(): { service: AuthService; httpMock: HttpTestingController } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'login', children: [] }, { path: '**', children: [] }]),
      ],
    });
    return {
      service: TestBed.inject(AuthService),
      httpMock: TestBed.inject(HttpTestingController),
    };
  }

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('stores tokens in sessionStorage, not localStorage', () => {
    const { service, httpMock } = bootstrap();
    const token: import('../../models').TokenResponse = {
      accessToken:  makeJwt(validPayload),
      refreshToken: 'raw-refresh-token',
      expiresIn:    900,
    };

    service.login({ email: 'a@b.com', password: 'password1' }).subscribe();

    const req = httpMock.expectOne('/api/v1/auth/login');
    req.flush(token);

    const profileReq = httpMock.expectOne(r => r.url.includes('/api/v1/users/'));
    profileReq.flush({ id: 'user-123', role: UserRole.ADMIN, status: UserStatus.ACTIVE,
                       tenantId: 'tenant-abc', email: 'a@b.com',
                       firstName: 'A', lastName: 'B', createdAt: '', updatedAt: '' });

    expect(sessionStorage.getItem('access_token')).toBeTruthy();
    expect(sessionStorage.getItem('refresh_token')).toBe('raw-refresh-token');
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
    httpMock.verify();
  });

  it('isAuthenticated() returns false when no token is stored', () => {
    const { service, httpMock } = bootstrap();
    expect(service.isAuthenticated()).toBe(false);
    httpMock.verify();
  });

  it('isAuthenticated() returns true for a valid non-expired token', () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();
    expect(service.isAuthenticated()).toBe(true);
    httpMock.verify();
  });

  it('isAuthenticated() returns false for an expired token', () => {
    const expiredPayload = { ...validPayload, exp: pastExp };
    sessionStorage.setItem('access_token', makeJwt(expiredPayload));
    const { service, httpMock } = bootstrap();
    expect(service.isAuthenticated()).toBe(false);
    httpMock.verify();
  });

  it('isAuthenticated() returns false for a malformed token', () => {
    sessionStorage.setItem('access_token', 'not.a.jwt');
    const { service, httpMock } = bootstrap();
    expect(service.isAuthenticated()).toBe(false);
    httpMock.verify();
  });

  it('fetches the full profile when rehydrating a session from storage', async () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();

    // Synchronously, the JWT-derived placeholder keeps guards working…
    expect(service.hasRole(UserRole.ADMIN)).toBe(true);
    expect(service.currentUser()?.firstName).toBe('');

    // …and the profile GET is issued on the following microtask.
    await Promise.resolve();
    const req = httpMock.expectOne('/api/v1/users/user-123');
    req.flush({
      id: 'user-123', tenantId: 'tenant-abc', email: 'demo@demo.com',
      firstName: 'Demo', lastName: 'Admin', role: UserRole.ADMIN,
      status: UserStatus.ACTIVE, createdAt: '', updatedAt: '',
    });

    expect(service.currentUser()?.firstName).toBe('Demo');
    expect(service.currentUser()?.email).toBe('demo@demo.com');
    httpMock.verify();
  });

  it('keeps the JWT-derived user when the rehydration profile fetch fails', async () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();

    await Promise.resolve();
    httpMock.expectOne('/api/v1/users/user-123')
      .flush({}, { status: 500, statusText: 'Server Error' });

    expect(service.currentUser()?.id).toBe('user-123');
    expect(service.hasRole(UserRole.ADMIN)).toBe(true);
    httpMock.verify();
  });

  it('does not issue a profile fetch when the stored token is expired', async () => {
    sessionStorage.setItem('access_token', makeJwt({ ...validPayload, exp: pastExp }));
    const { httpMock } = bootstrap();

    await Promise.resolve();
    httpMock.verify();
  });

  it('hasRole() returns true when user has the exact role', () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();
    expect(service.hasRole(UserRole.ADMIN)).toBe(true);
    httpMock.verify();
  });

  it('hasRole() returns false when user has a different role', () => {
    const viewerPayload = { ...validPayload, roles: [UserRole.VIEWER] };
    sessionStorage.setItem('access_token', makeJwt(viewerPayload));
    const { service, httpMock } = bootstrap();
    expect(service.hasRole(UserRole.ADMIN)).toBe(false);
    httpMock.verify();
  });

  it('hasAnyRole() returns true when user has one of the allowed roles', () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();
    expect(service.hasAnyRole([UserRole.MANAGER, UserRole.ADMIN])).toBe(true);
    httpMock.verify();
  });

  it('hasAnyRole() returns false when user has none of the allowed roles', () => {
    const viewerPayload = { ...validPayload, roles: [UserRole.VIEWER] };
    sessionStorage.setItem('access_token', makeJwt(viewerPayload));
    const { service, httpMock } = bootstrap();
    expect(service.hasAnyRole([UserRole.ADMIN, UserRole.MANAGER])).toBe(false);
    httpMock.verify();
  });

  it('hasAnyRole() returns false when no user is set', () => {
    const { service, httpMock } = bootstrap();
    expect(service.hasAnyRole([UserRole.ADMIN])).toBe(false);
    httpMock.verify();
  });

  it('logout() removes tokens from sessionStorage', () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    sessionStorage.setItem('refresh_token', 'some-refresh');
    const { service, httpMock } = bootstrap();

    service.logout().subscribe();

    const req = httpMock.expectOne('/api/v1/auth/logout');
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(sessionStorage.getItem('access_token')).toBeNull();
    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    httpMock.verify();
  });

  it('logout() without a refresh token clears state without HTTP call', () => {
    sessionStorage.setItem('access_token', makeJwt(validPayload));
    const { service, httpMock } = bootstrap();

    service.logout().subscribe();

    httpMock.expectNone('/api/v1/auth/logout');
    expect(sessionStorage.getItem('access_token')).toBeNull();
    httpMock.verify();
  });

  describe('expired access token with a refresh token still in storage', () => {
    beforeEach(() => {
      sessionStorage.setItem('access_token', makeJwt({ ...validPayload, exp: pastExp }));
      sessionStorage.setItem('refresh_token', 'refresh-1');
    });

    it('keeps the refresh token on startup and exchanges it on demand', () => {
      const { service, httpMock } = bootstrap();
      expect(service.isAuthenticated()).toBe(false);
      expect(service.canRefresh()).toBe(true);

      let authenticated: boolean | undefined;
      service.ensureAuthenticated().subscribe(ok => { authenticated = ok; });
      const req = httpMock.expectOne('/api/v1/auth/refresh');
      expect(req.request.body).toEqual({ refreshToken: 'refresh-1' });
      req.flush({ accessToken: makeJwt(validPayload), refreshToken: 'refresh-2', expiresIn: 900 });

      expect(authenticated).toBe(true);
      expect(service.isAuthenticated()).toBe(true);
      expect(service.hasRole(UserRole.ADMIN)).toBe(true);
      expect(sessionStorage.getItem('refresh_token')).toBe('refresh-2');
    });

    it('shares one refresh between parallel callers, because a reused token ends every session', () => {
      const { service, httpMock } = bootstrap();
      const results: boolean[] = [];

      service.ensureAuthenticated().subscribe(ok => results.push(ok));
      service.ensureAuthenticated().subscribe(ok => results.push(ok));
      httpMock.expectOne('/api/v1/auth/refresh')
        .flush({ accessToken: makeJwt(validPayload), refreshToken: 'refresh-2', expiresIn: 900 });

      expect(results).toEqual([true, true]);
    });

    it('does not loop when the API keeps answering 401 after the refresh', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(withInterceptors([authInterceptor])),
          provideHttpClientTesting(),
          provideRouter([{ path: '**', children: [] }]),
        ],
      });
      const httpMock = TestBed.inject(HttpTestingController);
      const http = TestBed.inject(HttpClient);
      const unauthorized = { status: 401, statusText: 'Unauthorized' };
      const counts = { refresh: 0, other: 0 };

      TestBed.inject(AuthService).ensureAuthenticated().subscribe();
      http.get('/api/v1/orders').subscribe({ error: () => undefined });

      // Answer until the app goes quiet: refreshes succeed, everything else is a 401.
      for (let round = 0; round < 20; round++) {
        for (const req of httpMock.match(() => true)) {
          if (req.request.url.endsWith('/auth/refresh')) {
            counts.refresh++;
            req.flush({ accessToken: makeJwt(validPayload), refreshToken: `r-${counts.refresh}`, expiresIn: 900 });
          } else {
            counts.other++;
            req.flush({}, unauthorized);
          }
        }
        await Promise.resolve();
      }

      // One first try and one retry each for /orders and the profile, then it stops.
      expect(counts.other).toBe(4);
      expect(counts.refresh).toBeLessThanOrEqual(3);
      httpMock.verify();
    });

    it('ends the session when the server rejects the refresh token', () => {
      const { service, httpMock } = bootstrap();

      let authenticated: boolean | undefined;
      service.ensureAuthenticated().subscribe(ok => { authenticated = ok; });
      httpMock.expectOne('/api/v1/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });

      expect(authenticated).toBe(false);
      expect(sessionStorage.getItem('refresh_token')).toBeNull();
    });

    it('keeps the refresh token when the server cannot be reached', () => {
      const { service, httpMock } = bootstrap();

      let authenticated: boolean | undefined;
      service.ensureAuthenticated().subscribe(ok => { authenticated = ok; });
      httpMock.expectOne('/api/v1/auth/refresh').error(new ProgressEvent('error'));

      expect(authenticated).toBe(false);
      expect(sessionStorage.getItem('refresh_token')).toBe('refresh-1');
    });
  });
});
