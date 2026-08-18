import { z } from 'zod';
import { Role, roleSchema } from './roles';

/** Shape returned by GET /api/auth/me and embedded in the admin user list. */
export const publicUserSchema = z.object({
  id: z.string().uuid(),
  discordId: z.string(),
  username: z.string(),
  globalName: z.string().nullable(),
  avatarUrl: z.string().url().nullable(),
  globalRole: roleSchema,
  createdAt: z.string(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;

/**
 * OWNER is deliberately not assignable over the API: it comes from
 * OWNER_DISCORD_ID at login time only (README §6).
 */
export const assignableRoleSchema = z.enum([Role.GAME_MASTER, Role.PLAYER]);
export type AssignableRole = z.infer<typeof assignableRoleSchema>;

export const updateRoleBodySchema = z.object({
  role: assignableRoleSchema,
});
export type UpdateRoleBody = z.infer<typeof updateRoleBodySchema>;

export const listUsersQuerySchema = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  role: roleSchema.optional(),
  take: z.coerce.number().int().min(1).max(100).default(50),
  skip: z.coerce.number().int().min(0).default(0),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const listUsersResponseSchema = z.object({
  users: z.array(publicUserSchema),
  total: z.number().int(),
});
export type ListUsersResponse = z.infer<typeof listUsersResponseSchema>;

/** Name of the session cookie. Shared so the API and any tooling agree. */
export const SESSION_COOKIE = 'enigm_sid';
