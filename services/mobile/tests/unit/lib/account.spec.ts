import { accountOf } from '../../../src/lib/account';

const ANA = 'a0000000-0000-4000-8000-00000000000a';
const BEN = 'b0000000-0000-4000-8000-00000000000b';
const jwt = (payload: unknown) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

it('names the account by its own id, the same for every token it has', () => {
  expect(accountOf(jwt({ sub: ANA, iat: 1 }))).toBe(ANA);
  expect(accountOf(jwt({ sub: ANA, iat: 2, email: 'ñandú@ejemplo.es' }))).toBe(ANA);
  expect(accountOf(jwt({ sub: BEN }))).toBe(BEN);
});

it.each([
  ['missing', null], ['undefined', undefined], ['empty', ''], ['opaque', 'opaque'], ['not base64', 'a.*.c'],
  ['not JSON', 'a.b.c'], ['JSON but no object', jwt(null)], ['without a body', 'a'],
])('a token that is %s names nobody', (_n, token) => expect(accountOf(token)).toBeNull());

it.each([
  ['none', {}], ['null', { sub: null }], ['a number', { sub: 7 }], ['empty', { sub: '' }], ['a name', { sub: 'ana' }],
  ['an e-mail', { sub: 'ana@ejemplo.es' }], ['an id with something added', { sub: `${ANA}x` }], ['two lines', { sub: `${ANA}\n${BEN}` }],
  ['the id in another claim only', { id: ANA, userId: ANA }],
])('an account id that is %s is nobody, and nothing is made up in its place', (_n, payload) => {
  expect(accountOf(jwt(payload))).toBeNull();
});
