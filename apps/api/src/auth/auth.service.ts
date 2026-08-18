import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { Role, type User } from '@enigm/db';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import {
  DISCORD_API,
  DiscordOAuth,
  generateCodeVerifier,
  generateState,
} from './discord-oauth';

/** Only the fields we use from GET /users/@me. */
const discordProfileSchema = z.object({
  id: z.string(),
  username: z.string(),
  global_name: z.string().nullish(),
  avatar: z.string().nullish(),
});

type DiscordProfile = z.infer<typeof discordProfileSchema>;

const SCOPES = ['identify'];

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly discord = new DiscordOAuth(
    env.DISCORD_CLIENT_ID,
    env.DISCORD_CLIENT_SECRET,
    env.DISCORD_REDIRECT_URI,
  );

  constructor(private readonly prisma: PrismaService) {}

  /** state + PKCE verifier are handed back so the controller can cookie them. */
  createAuthorizationUrl(): { url: string; state: string; codeVerifier: string } {
    const state = generateState();
    const codeVerifier = generateCodeVerifier();
    const url = this.discord.createAuthorizationUrl(state, codeVerifier, SCOPES);
    return { url, state, codeVerifier };
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<DiscordProfile> {
    let accessToken: string;
    try {
      accessToken = await this.discord.exchangeCode(code, codeVerifier);
    } catch (err) {
      this.logger.warn(`Discord code exchange failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Discord rejected the authorization code');
    }

    const res = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new UnauthorizedException(`Discord profile fetch failed (${res.status})`);
    }

    const parsed = discordProfileSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new UnauthorizedException('Unexpected Discord profile payload');
    }
    return parsed.data;
  }

  /**
   * Creates or refreshes the local user.
   * The account matching OWNER_DISCORD_ID is always forced to OWNER; everyone
   * else defaults to PLAYER on first login and is promoted from the admin UI.
   * Existing roles are never downgraded here.
   */
  async upsertFromDiscord(profile: DiscordProfile): Promise<User> {
    const isOwner = profile.id === env.OWNER_DISCORD_ID;
    const identity = {
      username: profile.username,
      globalName: profile.global_name ?? null,
      avatarUrl: avatarUrl(profile),
      lastLoginAt: new Date(),
    };

    return this.prisma.user.upsert({
      where: { discordId: profile.id },
      create: {
        discordId: profile.id,
        globalRole: isOwner ? Role.OWNER : Role.PLAYER,
        ...identity,
      },
      update: {
        ...identity,
        ...(isOwner ? { globalRole: Role.OWNER } : {}),
      },
    });
  }
}

function avatarUrl(profile: DiscordProfile): string | null {
  if (!profile.avatar) return null;
  const ext = profile.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.${ext}?size=128`;
}
