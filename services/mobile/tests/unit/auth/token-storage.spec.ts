import { endSession, getToken, getUserType, isLoggedIn, readSession, sessionGeneration, startSession } from '../../../src/auth/token-storage';

// What happens when several of these meet is in tests/unit/security/session-lifecycle.spec.ts.
describe('token-storage', () => {
  beforeEach(async () => { await endSession(); });
  const start = (tokens: Parameters<typeof startSession>[0]) => startSession(tokens, sessionGeneration());

  it('keeps and returns the session', async () => {
    expect(await start({ accessToken: 'tok-123', refreshToken: 'refresh-abc', userType: 'author' })).toBe(true);
    expect(await getToken()).toBe('tok-123');
    expect(await getUserType()).toBe('author');
    expect(await isLoggedIn()).toBe(true);
    expect(await readSession()).toMatchObject({ accessToken: 'tok-123', refreshToken: 'refresh-abc', account: null });
  });

  it('has nothing when nobody is signed in', async () => {
    expect(await readSession()).toMatchObject({ accessToken: null, refreshToken: null, account: null });
    expect([await getToken(), await getUserType(), await isLoggedIn()]).toEqual([null, null, false]);
  });

  it('signing out removes everything, and returns what ended', async () => {
    await start({ accessToken: 'tok-abc', refreshToken: 'refresh-xyz', userType: 'personal' });
    expect(await endSession()).toMatchObject({ accessToken: 'tok-abc', refreshToken: 'refresh-xyz' });
    expect([await getToken(), await getUserType(), await isLoggedIn()]).toEqual([null, null, false]);
    expect((await readSession()).refreshToken).toBeNull();
  });

  it('a new sign-in takes nothing over from the one before', async () => {
    await start({ accessToken: 'one', refreshToken: 'refresh-one', userType: 'author' });
    await start({ accessToken: 'two' });
    expect(await readSession()).toMatchObject({ accessToken: 'two', refreshToken: null });
    expect(await getUserType()).toBeNull();
  });
});
