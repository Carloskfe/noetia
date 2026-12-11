import { endSession, getToken, getUserType, isLoggedIn, readSession, sessionGeneration, startSession } from '../../../src/auth/token-storage';

const jwt = (sub: string, n = 0) => `h.${Buffer.from(JSON.stringify({ sub, n })).toString('base64url')}.s`;
const A = 'a0000000-0000-4000-8000-00000000000a';

// What happens when several of these meet is in tests/unit/security/session-lifecycle.spec.ts.
describe('token-storage', () => {
  beforeEach(async () => { await endSession(); });
  const start = (tokens: Parameters<typeof startSession>[0]) => startSession(tokens, sessionGeneration());

  it('keeps and returns the session', async () => {
    expect(await start({ accessToken: jwt(A, 1), refreshToken: `${A}:abc`, userType: 'author' })).toBe(true);
    expect(await getToken()).toBe(jwt(A, 1));
    expect(await getUserType()).toBe('author');
    expect(await isLoggedIn()).toBe(true);
    expect(await readSession()).toMatchObject({ accessToken: jwt(A, 1), refreshToken: `${A}:abc`, account: A });
  });

  it('has nothing when nobody is signed in', async () => {
    expect(await readSession()).toMatchObject({ accessToken: null, refreshToken: null, account: null });
    expect([await getToken(), await getUserType(), await isLoggedIn()]).toEqual([null, null, false]);
  });

  it('signing out removes everything, and returns what ended', async () => {
    await start({ accessToken: jwt(A, 2), refreshToken: `${A}:xyz`, userType: 'personal' });
    expect(await endSession()).toMatchObject({ accessToken: jwt(A, 2), refreshToken: `${A}:xyz` });
    expect([await getToken(), await getUserType(), await isLoggedIn()]).toEqual([null, null, false]);
    expect((await readSession()).refreshToken).toBeNull();
  });

  it('a new sign-in takes nothing over from the one before', async () => {
    await start({ accessToken: jwt(A, 3), refreshToken: `${A}:one`, userType: 'author' });
    await start({ accessToken: jwt(A, 4) });
    expect(await readSession()).toMatchObject({ accessToken: jwt(A, 4), refreshToken: null });
    expect(await getUserType()).toBeNull();
  });
});
