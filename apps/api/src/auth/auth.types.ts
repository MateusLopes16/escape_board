import type { Request } from 'express';
import type { User } from '@enigm/db';
import type { PublicUser } from '@enigm/shared';

export interface AuthenticatedRequest extends Request {
  user: User;
  sessionId: string;
}

/** Strips everything the browser has no business seeing. */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    discordId: user.discordId,
    username: user.username,
    globalName: user.globalName,
    avatarUrl: user.avatarUrl,
    globalRole: user.globalRole,
    createdAt: user.createdAt.toISOString(),
  };
}
