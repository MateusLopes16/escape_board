import { z } from 'zod';

/**
 * Mirrors the `Role` enum in packages/db/prisma/schema.prisma.
 * Kept here (and not imported from Prisma) so the browser bundle never pulls in
 * the Prisma client.
 */
export const Role = {
  OWNER: 'OWNER',
  GAME_MASTER: 'GAME_MASTER',
  PLAYER: 'PLAYER',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const roleSchema = z.nativeEnum(Role);

/**
 * Roles are hierarchical: an OWNER can do anything a GAME_MASTER can, and a
 * GAME_MASTER can open the player view (README §6).
 */
export const ROLE_RANK: Record<Role, number> = {
  [Role.OWNER]: 3,
  [Role.GAME_MASTER]: 2,
  [Role.PLAYER]: 1,
};

/** True when `role` is at least as privileged as `required`. */
export function hasRole(role: Role, required: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

export const ROLE_LABEL: Record<Role, string> = {
  [Role.OWNER]: 'Owner',
  [Role.GAME_MASTER]: 'Game master',
  [Role.PLAYER]: 'Player',
};
