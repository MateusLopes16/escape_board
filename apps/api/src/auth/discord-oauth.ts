import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';

/**
 * Discord OAuth2 authorization-code flow with PKCE, on Node's stdlib.
 *
 * The README suggested `arctic`, but that package (and the whole oslo ecosystem
 * it belongs to) is now deprecated on npm. The flow is small enough that owning
 * it beats depending on unmaintained code for the auth core.
 *
 * Spec: https://discord.com/developers/docs/topics/oauth2
 */

export const DISCORD_API = 'https://discord.com/api/v10';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const TOKEN_URL = `${DISCORD_API}/oauth2/token`;

const base64url = (buf: Buffer): string => buf.toString('base64url');

/** Opaque anti-CSRF value echoed back by Discord on the callback. */
export const generateState = (): string => base64url(randomBytes(32));

/** PKCE code verifier: 43-128 chars of unreserved characters (RFC 7636). */
export const generateCodeVerifier = (): string => base64url(randomBytes(32));

const codeChallenge = (verifier: string): string =>
  base64url(createHash('sha256').update(verifier).digest());

const tokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string(),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
});

export class DiscordOAuth {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly redirectUri: string,
  ) {}

  createAuthorizationUrl(state: string, verifier: string, scopes: string[]): string {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('client_id', this.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('scope', scopes.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge(verifier));
    url.searchParams.set('code_challenge_method', 'S256');
    // Always re-run consent rather than silently reusing a previous grant.
    url.searchParams.set('prompt', 'consent');
    return url.toString();
  }

  /** Exchanges the one-time code for an access token. Throws on any failure. */
  async exchangeCode(code: string, verifier: string): Promise<string> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri,
        code_verifier: verifier,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Discord token exchange failed (${res.status}): ${detail.slice(0, 200)}`);
    }

    const parsed = tokenResponseSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error('Unexpected Discord token payload');
    return parsed.data.access_token;
  }
}
