import { saveToken, clearToken, saveUserType, getUserType, saveEmailConfirmed, getEmailConfirmed, postAuthRedirect, apiFetch } from '../../../lib/api';

const mockStorage: Record<string, string> = {};
const localStorageMock = {
  getItem: jest.fn((key: string) => mockStorage[key] ?? null),
  setItem: jest.fn((key: string, value: string) => { mockStorage[key] = value; }),
  removeItem: jest.fn((key: string) => { delete mockStorage[key]; }),
};

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockStorage).forEach(k => delete mockStorage[k]);
  Object.defineProperty(global, 'localStorage', { value: localStorageMock, writable: true });
});

describe('saveToken', () => {
  it('stores the token under "access_token" in localStorage', () => {
    saveToken('tok-abc');
    expect(localStorageMock.setItem).toHaveBeenCalledWith('access_token', 'tok-abc');
  });
});

describe('clearToken', () => {
  it('removes "access_token" from localStorage', () => {
    clearToken();
    expect(localStorageMock.removeItem).toHaveBeenCalledWith('access_token');
  });
});

describe('saveUserType', () => {
  it('stores a non-null userType in localStorage', () => {
    saveUserType('personal');
    expect(localStorageMock.setItem).toHaveBeenCalledWith('user_type', 'personal');
  });

  it('removes "user_type" when null is passed', () => {
    saveUserType(null);
    expect(localStorageMock.removeItem).toHaveBeenCalledWith('user_type');
  });
});

describe('getUserType', () => {
  it('returns the stored userType when window is defined', () => {
    mockStorage['user_type'] = 'author';
    expect(getUserType()).toBe('author');
  });

  it('returns null when no userType is stored', () => {
    expect(getUserType()).toBeNull();
  });

  it('returns null in a server-side (no window) context', () => {
    const windowSpy = jest.spyOn(global, 'window', 'get').mockReturnValue(undefined as any);
    expect(getUserType()).toBeNull();
    windowSpy.mockRestore();
  });
});

describe('saveEmailConfirmed / getEmailConfirmed', () => {
  it('stores "1" when confirmed is true', () => {
    saveEmailConfirmed(true);
    expect(localStorageMock.setItem).toHaveBeenCalledWith('email_confirmed', '1');
  });

  it('stores "0" when confirmed is false', () => {
    saveEmailConfirmed(false);
    expect(localStorageMock.setItem).toHaveBeenCalledWith('email_confirmed', '0');
  });

  it('returns true when value is "1"', () => {
    mockStorage['email_confirmed'] = '1';
    expect(getEmailConfirmed()).toBe(true);
  });

  it('returns false when value is "0"', () => {
    mockStorage['email_confirmed'] = '0';
    expect(getEmailConfirmed()).toBe(false);
  });

  it('returns true when key is absent (default for existing users)', () => {
    expect(getEmailConfirmed()).toBe(true);
  });

  it('returns true in a server-side (no window) context', () => {
    const windowSpy = jest.spyOn(global, 'window', 'get').mockReturnValue(undefined as any);
    expect(getEmailConfirmed()).toBe(true);
    windowSpy.mockRestore();
  });
});

describe('postAuthRedirect', () => {
  it('returns "/library" when a userType is present', () => {
    expect(postAuthRedirect('personal')).toBe('/library');
    expect(postAuthRedirect('author')).toBe('/library');
    expect(postAuthRedirect('editorial')).toBe('/library');
  });

  it('returns "/onboarding" when userType is null', () => {
    expect(postAuthRedirect(null)).toBe('/onboarding');
  });
});

describe('apiFetch', () => {
  const originalFetch = global.fetch;

  afterAll(() => { global.fetch = originalFetch; });

  it('makes a fetch call with the correct URL', async () => {
    const { apiFetch } = await import('../../../lib/api');
    const mockRes = { ok: true, json: jest.fn().mockResolvedValue({ id: 1 }) };
    global.fetch = jest.fn().mockResolvedValue(mockRes);
    localStorageMock.getItem.mockReturnValue(null as unknown as string);

    const result = await apiFetch('/books');

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/books'),
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(result).toEqual({ id: 1 });
  });

  it('attaches Authorization header when a token is stored', async () => {
    const { apiFetch } = await import('../../../lib/api');
    const mockRes = { ok: true, json: jest.fn().mockResolvedValue({}) };
    global.fetch = jest.fn().mockResolvedValue(mockRes);
    localStorageMock.getItem.mockReturnValue('my-access-token');

    await apiFetch('/protected');

    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer my-access-token' });
  });

  it('throws an error with the response status when the response is not ok', async () => {
    const { apiFetch } = await import('../../../lib/api');
    const mockRes = { ok: false, status: 401, json: jest.fn().mockResolvedValue({ message: 'Unauthorized' }) };
    global.fetch = jest.fn().mockResolvedValue(mockRes);
    localStorageMock.getItem.mockReturnValue(null as unknown as string);

    await expect(apiFetch('/secure')).rejects.toMatchObject({ status: 401 });
  });

  it('de-dupes concurrent refreshes — one /auth/refresh for many simultaneous 401s', async () => {
    // Reset the module so the shared in-flight refresh state starts clean.
    jest.resetModules();
    const { apiFetch } = await import('../../../lib/api');
    localStorageMock.getItem.mockImplementation((k: string) => mockStorage[k] ?? null);
    mockStorage['access_token'] = 'expired';

    let refreshCalls = 0;
    global.fetch = jest.fn((url: string, init?: any) => {
      if (typeof url === 'string' && url.includes('/auth/refresh')) {
        refreshCalls++;
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ accessToken: 'fresh' }) });
      }
      // Protected endpoint: 401 with the stale token, 200 once refreshed.
      const auth = init?.headers?.Authorization;
      if (auth === 'Bearer fresh') {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: 1 }) });
      }
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) });
    }) as unknown as typeof fetch;

    const results = await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c'), apiFetch('/d')]);

    expect(refreshCalls).toBe(1);                       // the whole point
    results.forEach((r) => expect(r).toEqual({ ok: 1 })); // all retried successfully
  });

  describe('redirectOnAuthFailure option', () => {
    const originalLocation = window.location;
    beforeEach(() => {
      delete (window as any).location;
      (window as any).location = { href: '/pricing' };
    });
    afterEach(() => { (window as any).location = originalLocation; });

    function unauthorizedEverywhere() {
      global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) })) as unknown as typeof fetch;
    }

    it('default: redirects to /login when the session cannot be refreshed (unchanged behaviour)', async () => {
      jest.resetModules();
      const { apiFetch } = await import('../../../lib/api');
      localStorageMock.getItem.mockImplementation((k: string) => mockStorage[k] ?? null);
      unauthorizedEverywhere();
      await expect(apiFetch('/subscriptions/me')).rejects.toMatchObject({ status: 401 });
      expect(window.location.href).toBe('/login');
    });

    it('false: throws 401 without navigating', async () => {
      jest.resetModules();
      const { apiFetch } = await import('../../../lib/api');
      localStorageMock.getItem.mockImplementation((k: string) => mockStorage[k] ?? null);
      unauthorizedEverywhere();
      await expect(apiFetch('/subscriptions/me', {}, { redirectOnAuthFailure: false })).rejects.toMatchObject({ status: 401 });
      expect(window.location.href).toBe('/pricing');
      expect((global.fetch as jest.Mock).mock.calls.map(([u]) => u)).toEqual([
        expect.stringContaining('/subscriptions/me'),
        expect.stringContaining('/auth/refresh'),
      ]);
    });

    it('no stored access token but a valid refresh session: refreshes, stores the token and retries with Bearer', async () => {
      jest.resetModules();
      const { apiFetch } = await import('../../../lib/api');
      localStorageMock.getItem.mockImplementation((k: string) => mockStorage[k] ?? null);
      global.fetch = jest.fn((url: string, init?: any) => {
        if (url.includes('/auth/refresh')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ accessToken: 'fresh' }) });
        if (init?.headers?.Authorization === 'Bearer fresh') return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ planId: 'p1' }) });
        return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) });
      }) as unknown as typeof fetch;

      const res = await apiFetch('/subscriptions/me', {}, { redirectOnAuthFailure: false });

      expect(res).toEqual({ planId: 'p1' });
      expect(mockStorage['access_token']).toBe('fresh');
      expect(window.location.href).toBe('/pricing');
    });

    it('maps an empty 200 body to {} (callers must not read it as a record)', async () => {
      jest.resetModules();
      const { apiFetch } = await import('../../../lib/api');
      global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')) })) as unknown as typeof fetch;
      await expect(apiFetch('/causes/preferences')).resolves.toEqual({});
    });
  });
});

describe('apiFetch for one account only (NEM-027 E-1A-I1-R1)', () => {
  const ANA = 'a0000000-0000-4000-8000-00000000000a';
  const BEN = 'b0000000-0000-4000-8000-00000000000b';
  const jwt = (sub: string, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
  const where = window.location;
  beforeEach(() => { delete (window as any).location; (window as any).location = { href: '/reader/b' }; localStorageMock.getItem.mockImplementation((k: string) => mockStorage[k] ?? null); });
  afterEach(() => { (window as any).location = where; });
  const answer = (status: number, body: object = {}) => ({ ok: status < 400, status, json: async () => body });
  const send = () => apiFetch('/books/b/progress', { method: 'POST', body: '{}' }, { account: ANA });

  it('sends while that account is signed in', async () => {
    mockStorage.access_token = jwt(ANA);
    global.fetch = jest.fn().mockResolvedValue(answer(201));
    await send();
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Authorization).toBe(`Bearer ${jwt(ANA)}`);
  });

  it.each([['another account', () => { mockStorage.access_token = jwt(BEN); }], ['nobody', () => {}]])('sends nothing for %s', async (_n, sign) => {
    sign();
    global.fetch = jest.fn();
    await expect(send()).rejects.toThrow('account changed');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not repeat the request with a token renewed for somebody else', async () => {
    mockStorage.access_token = jwt(ANA);
    global.fetch = jest.fn().mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200, { accessToken: jwt(BEN) }));
    await expect(send()).rejects.toThrow('Session expired');
    expect(mockStorage.access_token).toBe(jwt(ANA));
    expect((global.fetch as jest.Mock).mock.calls.map(([url]) => url.split('4000')[1])).toEqual(['/books/b/progress', '/auth/refresh']);
  });

  /** A 401, then a renewal during which `meanwhile` happens. */
  function renewal(meanwhile: () => void, renewed: string) {
    global.fetch = jest.fn(async (url: string, init: any) => {
      if (url.includes('/auth/refresh')) { meanwhile(); return answer(200, { accessToken: renewed }); }
      return init.headers.Authorization === `Bearer ${jwt(ANA)}` ? answer(401) : answer(201);
    }) as any;
    return () => (global.fetch as jest.Mock).mock.calls.filter(([url]) => url.includes('/progress')).map(([, i]) => i.headers.Authorization.slice(7));
  }

  it('a renewed token of the same account goes on with the request', async () => {
    mockStorage.access_token = jwt(ANA);
    const tokens = renewal(() => {}, jwt(ANA, 2));
    await send();
    expect(tokens()).toEqual([jwt(ANA), jwt(ANA, 2)]);
  });

  it('a renewal that answers late does not put the old account back over a new one', async () => {
    mockStorage.access_token = jwt(ANA);
    const tokens = renewal(() => { mockStorage.access_token = jwt(BEN); }, jwt(ANA, 2));
    await expect(send()).rejects.toThrow('Session expired');
    expect(mockStorage.access_token).toBe(jwt(BEN));
    expect(tokens()).toEqual([jwt(ANA)]);
  });

  it('nor does it sign in again whoever has just signed out', async () => {
    mockStorage.access_token = jwt(ANA);
    renewal(() => { delete mockStorage.access_token; }, jwt(ANA, 2));
    await expect(send()).rejects.toThrow('Session expired');
    expect(mockStorage.access_token).toBeUndefined();
  });

  it('another tab that renewed the same account first is not a change of account', async () => {
    mockStorage.access_token = jwt(ANA);
    const tokens = renewal(() => { mockStorage.access_token = jwt(ANA, 3); }, jwt(ANA, 2));
    await send();
    expect(tokens()).toEqual([jwt(ANA), jwt(ANA, 3)]);
  });
});
