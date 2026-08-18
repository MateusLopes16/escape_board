import { Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SESSION_COOKIE } from '@enigm/shared';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { Authenticated } from './roles.decorator';
import { CurrentUser } from './current-user.decorator';
import { toPublicUser } from './auth.types';
import type { User } from '@enigm/db';
import { env, isProd } from '../config/env';

const STATE_COOKIE = 'enigm_oauth_state';
const VERIFIER_COOKIE = 'enigm_oauth_verifier';
const OAUTH_COOKIE_MAX_AGE = 10 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  /** Step 1: send the browser to Discord with state + PKCE challenge. */
  @Get('discord/login')
  login(@Res() res: Response): void {
    const { url, state, codeVerifier } = this.auth.createAuthorizationUrl();
    const opts = { ...baseCookie(), maxAge: OAUTH_COOKIE_MAX_AGE };
    res.cookie(STATE_COOKIE, state, opts);
    res.cookie(VERIFIER_COOKIE, codeVerifier, opts);
    res.redirect(url);
  }

  /** Step 2: Discord redirects back here with ?code and ?state. */
  @Get('discord/callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const storedState = req.cookies?.[STATE_COOKIE] as string | undefined;
    const codeVerifier = req.cookies?.[VERIFIER_COOKIE] as string | undefined;
    res.clearCookie(STATE_COOKIE, baseCookie());
    res.clearCookie(VERIFIER_COOKIE, baseCookie());

    if (error) return redirectWithError(res, error);
    if (!code || !state || !storedState || !codeVerifier) {
      return redirectWithError(res, 'missing_oauth_parameters');
    }
    // Guards against CSRF on the callback: the state must be the one we issued.
    if (state !== storedState) return redirectWithError(res, 'state_mismatch');

    try {
      const profile = await this.auth.exchangeCode(code, codeVerifier);
      const user = await this.auth.upsertFromDiscord(profile);
      const sessionId = await this.sessions.create(user.id);
      res.cookie(SESSION_COOKIE, sessionId, {
        ...baseCookie(),
        maxAge: this.sessions.ttl * 1000,
      });
      res.redirect(env.WEB_ORIGIN);
    } catch {
      redirectWithError(res, 'discord_auth_failed');
    }
  }

  /** Current user, or 401 when signed out. The SPA calls this on boot. */
  @Get('me')
  @Authenticated()
  me(@CurrentUser() user: User) {
    return toPublicUser(user);
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res() res: Response): Promise<void> {
    const sessionId = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (sessionId) await this.sessions.destroy(sessionId);
    res.clearCookie(SESSION_COOKIE, baseCookie());
    res.status(204).send();
  }
}

function baseCookie() {
  return {
    httpOnly: true,
    // Lax still sends the cookie on the top-level redirect back from Discord.
    sameSite: 'lax' as const,
    secure: isProd,
    path: '/',
    domain: env.COOKIE_DOMAIN,
  };
}

function redirectWithError(res: Response, reason: string): void {
  const url = new URL('/login', env.WEB_ORIGIN);
  url.searchParams.set('error', reason);
  res.redirect(url.toString());
}
