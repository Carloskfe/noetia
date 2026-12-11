import { apiClient } from '../../../src/api/client';
import { saveToken, saveRefreshToken, getRefreshToken, getToken, clearToken } from '../../../src/auth/token-storage';

const mockOk = (body: unknown) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response);
};

const mockFail = (status: number, message: string) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status,
    json: jest.fn().mockResolvedValue({ message }),
  } as unknown as Response);
};

afterEach(() => jest.restoreAllMocks());

describe('apiClient.get', () => {
  it('calls fetch with the correct URL and headers', async () => {
    mockOk({ items: [] });
    await apiClient.get('/books');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/books'),
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it('returns parsed JSON on success', async () => {
    mockOk({ title: 'Book A' });
    const result = await apiClient.get('/books/1');
    expect(result).toEqual({ title: 'Book A' });
  });

  it('throws with status on non-OK response', async () => {
    mockFail(404, 'Not found');
    await expect(apiClient.get('/missing')).rejects.toMatchObject({ status: 404 });
  });
});

describe('apiClient.post', () => {
  it('calls fetch with POST method, Content-Type header, and serialised body', async () => {
    mockOk({ id: 'new-id' });
    await apiClient.post('/books', { title: 'New Book' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/books'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: 'New Book' }),
      }),
    );
  });

  it('returns parsed JSON on success', async () => {
    mockOk({ id: 'created' });
    const result = await apiClient.post('/books', {});
    expect(result).toEqual({ id: 'created' });
  });

  it('sends no body when body is undefined', async () => {
    mockOk({});
    await apiClient.post('/logout');
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.body).toBeUndefined();
  });
});

describe('apiClient.patch', () => {
  it('calls fetch with PATCH method and serialised body', async () => {
    mockOk({ id: '1' });
    await apiClient.patch('/books/1', { title: 'Updated' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/books/1'),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ title: 'Updated' }),
      }),
    );
  });
});

describe('apiClient.delete', () => {
  it('calls fetch with DELETE method', async () => {
    mockOk({});
    await apiClient.delete('/books/1');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/books/1'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('apiClient silent token refresh on 401', () => {
  beforeEach(async () => { await clearToken(); });

  it('refreshes once and retries, de-duping concurrent 401s, and stores the rotated token', async () => {
    await saveToken('expired');
    await saveRefreshToken('refresh-1');

    let refreshCalls = 0;
    global.fetch = jest.fn((url: string, init?: any) => {
      if (typeof url === 'string' && url.includes('/auth/refresh')) {
        refreshCalls++;
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ accessToken: 'fresh', refreshToken: 'refresh-2' }) });
      }
      // Protected endpoint: 401 with the stale token, 200 once refreshed.
      if (init?.headers?.Authorization === 'Bearer fresh') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: 1 }) });
      }
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) });
    }) as unknown as typeof fetch;

    const results = await Promise.all([apiClient.get('/a'), apiClient.get('/b'), apiClient.get('/c')]);

    expect(refreshCalls).toBe(1);                        // one shared refresh
    results.forEach((r) => expect(r).toEqual({ ok: 1 })); // all retried OK
    expect(await getRefreshToken()).toBe('refresh-2');    // rotated token persisted
  });

  it('rejects with 401 when there is no stored refresh token (no retry)', async () => {
    await saveToken('expired'); // no refresh token
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 401, json: () => Promise.resolve({ message: 'nope' }),
    } as unknown as Response);

    await expect(apiClient.get('/x')).rejects.toMatchObject({ status: 401 });
  });
});

describe('a request that belongs to one account (NEM-027 PA-I1-03)', () => {
  const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
  const ANA = 'a0000000-0000-4000-8000-00000000000a';
  const BEN = 'b0000000-0000-4000-8000-00000000000b';
  beforeEach(async () => { await clearToken(); });

  it('is sent while that account is signed in', async () => {
    await saveToken(jwt(ANA));
    mockOk({});
    await apiClient.post('/books/b1/progress', { phraseIndex: 4 }, { account: ANA });
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers.Authorization).toBe(`Bearer ${jwt(ANA)}`);
  });

  it.each([['another account', jwt(BEN)], ['nobody', null], ['an unreadable session', 'not-a-token']])(
    'is not sent at all when %s is signed in', async (_who, token) => {
      if (token) await saveToken(token);
      mockOk({});
      await expect(apiClient.post('/books/b1/progress', { phraseIndex: 4 }, { account: ANA })).rejects.toThrow('account changed');
      expect(global.fetch).not.toHaveBeenCalled();
    });
});

describe('a renewal and the account it was for (NEM-027 E-1A-R2)', () => {
  const jwt = (sub: string, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
  const ANA = 'a0000000-0000-4000-8000-00000000000a';
  const BEN = 'b0000000-0000-4000-8000-00000000000b';
  const answer = (status: number, body: object = {}) => ({ ok: status < 400, status, json: async () => body });
  let tokens: string[];
  beforeEach(async () => {
    await clearToken();
    await saveToken(jwt(ANA));
    await saveRefreshToken('refresh-ana');
    tokens = [];
  });
  function renewal(meanwhile: () => Promise<void>, renewed: string) {
    global.fetch = jest.fn(async (url: string, init: any) => {
      if (url.includes('/auth/refresh')) { await meanwhile(); return answer(200, { accessToken: renewed, refreshToken: 'renewed' }); }
      tokens.push(init.headers.Authorization.slice(7));
      return init.headers.Authorization === `Bearer ${jwt(ANA)}` ? answer(401) : answer(201);
    }) as any;
  }
  const send = () => apiClient.post('/books/b/progress', { phraseIndex: 1 }, { account: ANA });

  it('the same account: the request goes on with the new token', async () => {
    renewal(async () => {}, jwt(ANA, 2));
    await send();
    expect(tokens).toEqual([jwt(ANA), jwt(ANA, 2)]);
  });

  it('another account signed in meanwhile keeps its session, and gets nothing', async () => {
    renewal(async () => { await clearToken(); await saveToken(jwt(BEN)); await saveRefreshToken('refresh-ben'); }, jwt(ANA, 2));
    await expect(send()).rejects.toMatchObject({ status: 401 });
    expect(await getToken()).toBe(jwt(BEN));
    expect(await getRefreshToken()).toBe('refresh-ben');
    expect(tokens).toEqual([jwt(ANA)]);
  });

  it('whoever signed out meanwhile stays signed out', async () => {
    renewal(clearToken, jwt(ANA, 2));
    await expect(send()).rejects.toMatchObject({ status: 401 });
    expect(await getToken()).toBeNull();
  });

  it('a token for somebody else is not taken', async () => {
    renewal(async () => {}, jwt(BEN));
    await expect(send()).rejects.toMatchObject({ status: 401 });
    expect(await getToken()).toBe(jwt(ANA));
    expect(tokens).toEqual([jwt(ANA)]);
  });
});
