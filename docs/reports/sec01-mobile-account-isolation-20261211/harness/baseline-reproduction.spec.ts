/**
 * SEC-01: the faults on the UNCHANGED code of main (8f2f294). A passing test means: the fault is there.
 * Made-up accounts and texts. To run: copy to services/mobile/tests/unit/ in a checkout of main.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { apiClient } from '../../src/api/client';
import { clearToken, getToken, saveRefreshToken, saveToken } from '../../src/auth/token-storage';
import { deleteFragment, loadFragments, saveFragment } from '../../src/offline/fragment-storage';
import { getUnsyncedProgress, saveProgress } from '../../src/offline/progress-storage';
import { syncOfflineData } from '../../src/offline/sync';

void NetInfo;
const A = 'token-of-A'; const B = 'token-of-B';
const gate = () => { let open!: () => void; const wait = new Promise<void>((r) => { open = r; }); return { wait, open }; };
const answer = (status: number, body: object = {}) => ({ ok: status < 400, status, json: async () => body });
const signIn = async (token: string, refresh?: string) => { await saveToken(token); if (refresh) await saveRefreshToken(refresh); }; // as the screens do
const settle = async () => { for (let i = 0; i < 50; i += 1) await Promise.resolve(); };
const client = {
  createFragment: (p: any) => apiClient.post<{ id: string }>('/fragments', p),
  deleteFragment: (id: string) => apiClient.delete<void>(`/fragments/${id}`),
  updateProgress: (p: any) => apiClient.post<void>(`/books/${p.bookId}/progress`, p),
};
const fragment = (localId = 'l1') => ({ localId, bookId: 'b', text: 'invented text of A', chapterIndex: 0, createdAt: 1, synced: false });
let sent: Array<{ url: string; as: string; body: any }>;
const record = (respond: (url: string, as: string) => any = () => answer(201, { id: 's1' })) => {
  global.fetch = jest.fn(async (url: string, init: any) => {
    const as = init.headers.Authorization?.slice(7) ?? ''; sent.push({ url, as, body: init.body && JSON.parse(init.body) });
    return respond(url, as);
  }) as any;
};
beforeEach(async () => {
  sent = [];
  for (const k of ['noetia_offline_fragments', 'noetia_unsynced_progress', 'noetia_progress_b']) await AsyncStorage.removeItem(k);
  await clearToken();
});

it('RD-1: B reads a fragment of A, and sends it as B', async () => {
  record();
  await signIn(A); await saveFragment(fragment()); await clearToken(); await signIn(B);
  expect((await loadFragments()).map((f) => f.text)).toEqual(['invented text of A']);
  await syncOfflineData(client as any);
  expect(sent).toMatchObject([{ as: B, body: { text: 'invented text of A' } }]);
});

it('the same for reading progress', async () => {
  record();
  await signIn(A); await saveProgress({ bookId: 'b', chapterIndex: 0, phraseIndex: 7, updatedAt: 1, synced: false }); await clearToken(); await signIn(B);
  expect(await getUnsyncedProgress()).toHaveLength(1);
  await syncOfflineData(client as any);
  expect(sent).toMatchObject([{ as: B, body: { phraseIndex: 7 } }]);
});

it('RD-5: a renewal that ends after the sign-out signs A in again', async () => {
  const g = gate();
  record((url) => (url.includes('/auth/refresh') ? g.wait.then(() => answer(200, { accessToken: 'renewed-A', refreshToken: 'r2' })) : answer(401)));
  await signIn(A, 'r1');
  const request = apiClient.get('/x').catch(() => {}); await settle();
  await clearToken(); g.open(); await request;
  expect(await getToken()).toBe('renewed-A');
});

it('RD-5: the same renewal replaces B by A', async () => {
  const g = gate();
  record((url, as) => (url.includes('/auth/refresh') ? g.wait.then(() => answer(200, { accessToken: 'renewed-A', refreshToken: 'r2' })) : answer(as === A ? 401 : 200)));
  await signIn(A, 'r1');
  const request = apiClient.get('/x').catch(() => {}); await settle();
  await clearToken(); await signIn(B, 'rB'); g.open(); await request;
  expect(await getToken()).toBe('renewed-A');
});

it('a sign-in that brings no refresh token leaves that of A, and the next renewal brings A back', async () => {
  record((url, as) => (url.includes('/auth/refresh') ? answer(200, { accessToken: 'renewed-A', refreshToken: 'r2' }) : answer(as === B ? 401 : 200)));
  await signIn(A, 'r1'); await signIn(B); // replaced without a sign-out
  await apiClient.get('/x');
  expect(sent[1].body).toEqual({ refreshToken: 'r1' });
  expect(await getToken()).toBe('renewed-A');
});

it('a request of A that has to be repeated is repeated as B, and the session becomes a mixture', async () => {
  // B signs in while the phone is still writing the renewed session of A.
  const g = gate();
  record((url, as) => (url.includes('/auth/refresh') ? answer(200, { accessToken: 'renewed-A', refreshToken: 'r2' }) : answer(as === A ? 401 : 201, { id: 's1' })));
  await signIn(A, 'r1');
  const write = (AsyncStorage.setItem as jest.Mock).getMockImplementation()!;
  (AsyncStorage.setItem as jest.Mock).mockImplementation(async (k: string, v: string) => { if (v === 'r2') await g.wait; return write(k, v); });
  const request = apiClient.post('/fragments', { text: 'invented text of A' }); await settle();
  await clearToken(); await signIn(B, 'rB'); g.open(); await request;
  (AsyncStorage.setItem as jest.Mock).mockImplementation(write);
  expect(sent.at(-1)).toMatchObject({ as: B, body: { text: 'invented text of A' } });
  expect([await getToken(), await AsyncStorage.getItem('noetia_refresh_token')]).toEqual([B, 'r2']);
});

it('two replays at once create the fragment twice', async () => {
  record();
  await signIn(A); await saveFragment(fragment());
  await Promise.all([syncOfflineData(client as any), syncOfflineData(client as any)]);
  expect(sent).toHaveLength(2);
});

it('a fragment deleted while it is being sent comes back: the late confirmation hides the deletion', async () => {
  const g = gate();
  record(() => g.wait.then(() => answer(201, { id: 's1' })) as any);
  await signIn(A); await saveFragment(fragment());
  const replay = syncOfflineData(client as any); await settle();
  await deleteFragment('l1'); g.open(); await replay;
  sent = []; await syncOfflineData(client as any);
  expect(sent).toEqual([]); // the server keeps it, and nobody asks for its deletion
});

it('two fragments saved at the same moment: one is lost', async () => {
  await Promise.all([saveFragment(fragment('l1')), saveFragment(fragment('l2'))]);
  expect(await loadFragments()).toHaveLength(1);
});
