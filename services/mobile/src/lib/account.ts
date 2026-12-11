/**
 * Which account a stored access token belongs to (NEM-027 E-1A-R2, PA-R1-01).
 *
 * MIRRORED FILE, byte-identical at:
 *   services/web/lib/account.ts
 *   services/mobile/src/lib/account.ts
 *
 * The API puts the user's own id in the token's `sub` claim, and its guard identifies the user by that
 * claim (auth.controller.ts, jwt.strategy.ts). It is the same for every token of one account.
 *
 * This only keeps local data of different people apart. The signature is not checked here, so it proves
 * nothing: authentication and authorization are the server's.
 */

/** users.id is a generated uuid. Anything else is not an account, and nothing is derived in its place. */
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Url(text: string): string {
  let bits = 0;
  let held = 0;
  let out = '';
  for (const c of text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error('not base64');
    held = ((held << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((held >> bits) & 0xff);
    }
  }
  return out;
}

/** The account id, or null when it cannot be established. Null never means "the same as before". */
export function accountOf(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const { sub } = JSON.parse(decodeBase64Url(token.split('.')[1]));
    return typeof sub === 'string' && ACCOUNT_ID.test(sub) ? sub : null;
  } catch {
    return null;
  }
}
