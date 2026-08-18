import { SetMetadata, applyDecorators, UseGuards } from '@nestjs/common';
import type { Role } from '@enigm/shared';
import { AuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';

export const ROLES_KEY = 'required_role';

/**
 * Requires a signed-in user with at least `role`. Roles are hierarchical, so
 * `@Roles(Role.GAME_MASTER)` also admits an OWNER (README §6).
 */
export const Roles = (role: Role) =>
  applyDecorators(SetMetadata(ROLES_KEY, role), UseGuards(AuthGuard, RolesGuard));

/** Requires a signed-in user of any role. */
export const Authenticated = () => UseGuards(AuthGuard);
