import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasRole, type Role } from '@enigm/shared';
import { ROLES_KEY } from './roles.decorator';
import type { AuthenticatedRequest } from './auth.types';

/** Runs after AuthGuard, which is what puts `req.user` in place. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user || !hasRole(user.globalRole, required)) {
      throw new ForbiddenException(`Requires role: ${required}`);
    }
    return true;
  }
}
