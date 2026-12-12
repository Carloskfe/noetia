/**
 * SEC-01: the real screens and hooks, over the fake phone and server. They must use the session and the stores correctly.
 * No device and no renderer is involved: see tests/helpers/hook-host.ts.
 */
import { elements, HookHost, textOf } from '../../helpers/hook-host';
import { ANA, BEN, note, Phone, settle } from '../../helpers/phone';
import { createSoundFactory, FakeNative } from '../lib/playback/expo-sound';

let mockNative: FakeNative;

let phone: Phone;
let app: ReturnType<Phone['start']>;
const mockAlert = jest.fn();
let online: (state: object) => void = () => {};
const mockSockets: any[] = [];
const hosts: HookHost<any>[] = [];

beforeEach(() => {
  phone = new Phone(); mockAlert.mockClear(); mockSockets.length = 0; mockNative = new FakeNative('ios');
  start();
});
afterEach(() => { hosts.splice(0).forEach((h) => h.unmount()); jest.useRealTimers(); });

function start() {
  app = phone.start();
  jest.doMock('react-native', () => ({
    ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Modal', 'SafeAreaView', 'Text', 'TextInput', 'TouchableOpacity', 'View', 'ScrollView', 'KeyboardAvoidingView', 'RefreshControl'].map((n) => [n, n])),
    StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios' }, Alert: { alert: mockAlert },
  }));
  jest.doMock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: (f: any) => { online = f; return () => {}; } } }));
  jest.doMock('@react-navigation/native', () => ({ useRoute: () => ({ params: { bookId: 'b1', bookTitle: 'T' } }), useNavigation: () => ({ setOptions: () => {}, goBack: () => {} }) }));
  jest.doMock('socket.io-client', () => ({ io: (url: string, o: any) => { const s = { url, token: o.auth.token, on: () => {}, emit: () => {}, disconnect: jest.fn() }; mockSockets.push(s); return s; } }));
  jest.doMock('expo-av', () => ({ Audio: { setAudioModeAsync: async () => ({}), Sound: function Sound() { return createSoundFactory(mockNative)(); } } }));
}
const mount = <P,>(component: (p: P) => any, props: P) => { const h = new HookHost(component, props); hosts.push(h); return h; };
const load = (path: string) => require(`../../../src/${path}`); // after start(), so that it shares the running app's modules
const until = async (h: HookHost<any>, rounds = 12) => { for (let i = 0; i < rounds; i += 1) { await settle(20); await h.settle(); } };

describe.each([['LoginScreen', 'screens/auth/LoginScreen', 'onLogin'], ['RegisterScreen', 'screens/auth/RegisterScreen', 'onRegister']])('%s', (name, path, done) => {
  const fill = (h: HookHost<any>, account: string) => {
    const inputs = elements(h.tree).filter((e) => e.type === 'TextInput');
    inputs.forEach((i) => i.props.onChangeText(i.props.secureTextEntry ? 'password' : account)); h.flush();
    return elements(h.tree).find((e) => e.type === 'TouchableOpacity' && e.props.accessibilityLabel)!.props;
  };

  it('signs in, and goes on only then', async () => {
    const next = jest.fn();
    const h = mount(load(path)[name], { onLogin: () => {}, onRegister: () => {}, [done]: next } as any);
    (phone as any).answer = (_m: string, _p: string, _t: string, b: any, reply: any) => reply(200, phone.issue(b.email));
    fill(h, ANA).onPress(); await until(h);
    expect(next).toHaveBeenCalledTimes(1);
    expect((await app.readSession()).account).toBe(ANA);
  });

  it('an answer that comes too late changes nothing and opens nothing', async () => {
    const next = jest.fn();
    const h = mount(load(path)[name], { onLogin: () => {}, onRegister: () => {}, [done]: next } as any);
    const real = (phone as any).answer.bind(phone);
    (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => (p === '/auth/register' ? reply(200, phone.issue(b.email)) : real(m, p, t, b, reply));
    const gate = phone.hold('answer POST /auth/');
    fill(h, ANA).onPress(); await until(h);
    await app.signIn(BEN); gate.open(); await until(h);
    expect(next).not.toHaveBeenCalled();
    expect((await app.readSession()).account).toBe(BEN);
  });
});

describe('signing in with Google, Facebook or Apple', () => {
  const buttons = async (kind: string, next: () => void, failed: (m: string) => void) => {
    const results: any = { google: { type: 'success', authentication: { idToken: 'g' } }, facebook: { type: 'success', params: { access_token: 'f' } } };
    jest.doMock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
    jest.doMock('expo-auth-session', () => ({ useAutoDiscovery: () => ({}), makeRedirectUri: () => 'x', useAuthRequest: (_c: any, d: any) => [{}, (d?.tokenEndpoint ? kind === 'facebook' && results.facebook : kind === 'google' && results.google) || null, async () => {}] }));
    jest.doMock('expo-apple-authentication', () => ({ AppleAuthenticationButton: 'AppleButton', AppleAuthenticationScope: {}, AppleAuthenticationButtonType: {}, AppleAuthenticationButtonStyle: {}, signInAsync: async () => ({ identityToken: 'a', fullName: null }) }));
    const h = mount(load('auth/SocialAuthButtons').SocialAuthButtons, { onSuccess: next, onError: failed } as any);
    if (kind === 'apple') elements(h.tree).find((e) => e.type === 'AppleButton')!.props.onPress();
    await until(h);
    return h;
  };
  beforeEach(() => {
    const real = (phone as any).answer.bind(phone);
    (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => (p.endsWith('/mobile') ? reply(200, { ...phone.issue(ANA), user: { userType: 'author' } }) : real(m, p, t, b, reply));
  });

  it.each(['google', 'facebook', 'apple'])('%s: signs in whole, with the kind of user', async (kind) => {
    const next = jest.fn(); const failed = jest.fn();
    await buttons(kind, next, failed);
    expect([next.mock.calls.length, failed.mock.calls.length]).toEqual([1, 0]);
    expect((await app.readSession()).account).toBe(ANA);
    expect(await app.getUserType()).toBe('author');
  });

  it.each(['google', 'facebook', 'apple'])('%s: an answer that comes after somebody else has signed in is ignored', async (kind) => {
    const gate = phone.hold(`answer POST /auth/${kind}/mobile`); const next = jest.fn();
    const h = await buttons(kind, next, () => {});
    expect(gate.reached()).toBe(true);
    await app.signIn(BEN); gate.open(); await until(h);
    expect(next).not.toHaveBeenCalled();
    expect((await app.readSession()).account).toBe(BEN);
  });
});

describe('signing out', () => {
  it('ends the session here before the server has answered, and then leaves', async () => {
    await app.signIn(ANA);
    const left = jest.fn();
    const h = mount(load('auth/AuthContext').AuthProvider, { onLogout: left, children: null } as any);
    phone.hold('POST /auth/logout');
    await h.tree.props.value.logout();
    expect(left).toHaveBeenCalledTimes(1);
    expect(phone.tokens()).toEqual({ access: null, refresh: null });
    expect(phone.sent.at(-1)).toMatchObject({ path: '/auth/logout', as: ANA });
  });

  it('a phone that cannot forget: the user stays and is told', async () => {
    await app.signIn(ANA);
    const left = jest.fn();
    const h = mount(load('auth/AuthContext').AuthProvider, { onLogout: left, children: null } as any);
    jest.doMock('../../../src/components/TourContext', () => ({ useTour: () => ({ resetAndShowTour: () => {} }) }));
    const AuthContext = h.tree.type._context ?? h.tree.type;
    AuthContext._currentValue = h.tree.props.value;
    const account = mount(load('screens/account/AccountScreen').AccountScreen, {}); await until(account);
    const { es } = load('i18n/es');
    elements(account.tree).find((e) => e.props.accessibilityLabel === es.account.logout)!.props.onPress();
    phone.failing = (s) => s.startsWith('remove');
    mockAlert.mock.calls[0][2][1].onPress(); await until(account);
    expect(left).not.toHaveBeenCalled();
    expect(mockAlert).toHaveBeenLastCalledWith(es.account.logout, es.account.logoutFailed);
    expect(load('i18n/en').en.account.logoutFailed).toBeTruthy();
  });
});

describe('the fragments screen', () => {
  const shown = (h: HookHost<any>) => (elements(h.tree).find((e) => e.type === 'FlatList')?.props.data ?? []).map((f: any) => f.text);

  it('(4) shows each person their own', async () => {
    const { FragmentsScreen } = load('screens/fragments/FragmentsScreen');
    phone.store.noetia_offline_fragments = JSON.stringify([note('de antes')]);
    await app.signIn(ANA); await app.saveFragment(ANA, note('de Ana'));
    const a = mount(FragmentsScreen, {}); await until(a);
    expect(shown(a)).toEqual(['de Ana']);
    a.unmount(); hosts.length = 0;
    await app.signOut(); await app.signIn(BEN);
    const b = mount(FragmentsScreen, {}); await until(b);
    expect(shown(b)).toEqual([]);
  });

  it('a list that arrives after the account changed is not shown', async () => {
    const { FragmentsScreen } = load('screens/fragments/FragmentsScreen');
    await app.signIn(ANA); await app.saveFragment(ANA, note('de Ana'));
    const gate = phone.hold('answer GET /fragments');
    const h = mount(FragmentsScreen, {}); await until(h);
    await app.signOut(); await app.signIn(BEN);
    gate.open(); await until(h);
    expect(shown(h)).toEqual([]);
  });

  it('deleting touches only the store and the session it was opened with', async () => {
    const { FragmentsScreen } = load('screens/fragments/FragmentsScreen');
    await app.signIn(ANA); await app.saveFragment(ANA, note('x'));
    const h = mount(FragmentsScreen, {}); await until(h);
    const list = elements(h.tree).find((e) => e.type === 'FlatList')!.props;
    list.renderItem({ item: list.data[0] }).props.onLongPress();
    await app.signOut(); await app.signIn(BEN); await app.saveFragment(BEN, note('x')); phone.sent.length = 0;
    await mockAlert.mock.calls[0][2][1].onPress();
    expect(phone.sent).toEqual([]);
    expect((await app.loadFragments(BEN)).map((f) => f.text)).toEqual(['x']);
    expect(await app.loadFragments(ANA)).toEqual([]);
  });
});

// The reader screen itself, with the session, is in reader-integration.spec.ts (SEC-01-I1).

describe('reconnecting', () => {
  const OFF = { isConnected: false, isInternetReachable: false }; const ON = { isConnected: true, isInternetReachable: true };
  it('replays what belongs to whoever is signed in at that moment', async () => {
    await app.signIn(ANA); await app.saveFragment(ANA, note('de Ana')); await app.saveFragment(BEN, note('de Ben'));
    mount(() => { load('hooks/useNetworkSync').useNetworkSync(); return null; }, {});
    online(OFF); online(ON); await settle(200);
    expect(phone.fragments.map((f) => [f.owner, f.text])).toEqual([[ANA, 'de Ana']]);
    await app.signOut(); online(OFF); online(ON); await settle(200);
    expect(phone.fragments).toHaveLength(1);
  });

  it('a live session that was left before it connected does not connect with the next person’s token', async () => {
    await app.signIn(ANA);
    const gate = phone.hold('get noetia_session');
    const h = mount(() => load('hooks/useClubSession').useClubSession('s1'), {}); await settle();
    h.unmount(); hosts.length = 0;
    const change = app.signOut().then(() => app.signIn(BEN));
    gate.open(); await change; await settle();
    expect(mockSockets).toEqual([]);
  });
});
