import {
  saveToken, getToken, clearToken,
  saveRefreshToken, getRefreshToken,
  saveUserType, getUserType, isLoggedIn, sessionGeneration,
} from '../../../src/auth/token-storage';

describe('token-storage', () => {
  beforeEach(async () => { await clearToken(); });

  describe('saveToken / getToken', () => {
    it('saves and retrieves the token', async () => {
      await saveToken('tok-123');
      expect(await getToken()).toBe('tok-123');
    });

    it('returns null when no token has been saved', async () => {
      expect(await getToken()).toBeNull();
    });
  });

  describe('clearToken', () => {
    it('removes the token', async () => {
      await saveToken('tok-abc');
      await clearToken();
      expect(await getToken()).toBeNull();
    });

    it('also removes the user type', async () => {
      await saveUserType('personal');
      await clearToken();
      expect(await getUserType()).toBeNull();
    });

    it('also removes the refresh token', async () => {
      await saveRefreshToken('refresh-xyz');
      await clearToken();
      expect(await getRefreshToken()).toBeNull();
    });
  });

  describe('saveRefreshToken / getRefreshToken', () => {
    it('saves and retrieves the refresh token', async () => {
      await saveRefreshToken('refresh-abc');
      expect(await getRefreshToken()).toBe('refresh-abc');
    });

    it('returns null when no refresh token is saved', async () => {
      expect(await getRefreshToken()).toBeNull();
    });
  });

  describe('saveUserType / getUserType', () => {
    it('saves and retrieves the user type', async () => {
      await saveUserType('author');
      expect(await getUserType()).toBe('author');
    });

    it('returns null when no user type is saved', async () => {
      expect(await getUserType()).toBeNull();
    });
  });

  describe('isLoggedIn', () => {
    it('returns true when a token is stored', async () => {
      await saveToken('valid-token');
      expect(await isLoggedIn()).toBe(true);
    });

    it('returns false when no token is stored', async () => {
      expect(await isLoggedIn()).toBe(false);
    });
  });
});

describe('sessionGeneration (NEM-027 E-1A-R2)', () => {
  const jwt = (sub: string, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
  const ANA = 'a0000000-0000-4000-8000-00000000000a';
  const BEN = 'b0000000-0000-4000-8000-00000000000b';
  const changes = async (run: () => Promise<void>) => { const before = sessionGeneration(); await run(); return sessionGeneration() !== before; };

  it('stays for a renewed token, and changes for anything else', async () => {
    await clearToken();
    expect(await changes(() => saveToken(jwt(ANA)))).toBe(true);
    expect(await changes(() => saveToken(jwt(ANA, 2)))).toBe(false);
    expect(await changes(() => saveToken(jwt(BEN)))).toBe(true);
    expect(await changes(() => saveToken('opaque'))).toBe(true);
    expect(await changes(() => saveToken('opaque'))).toBe(true); // nobody is not "the same as before"
    expect(await changes(clearToken)).toBe(true);
  });
});
