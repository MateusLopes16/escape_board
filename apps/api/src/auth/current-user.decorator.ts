import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { User } from '@enigm/db';
import type { AuthenticatedRequest } from './auth.types';

/** Injects the User row that AuthGuard resolved. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): User => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().user;
});
