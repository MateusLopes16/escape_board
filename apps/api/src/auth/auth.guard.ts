import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SESSION_COOKIE } from '@enigm/shared';
import { SessionService } from './session.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from './auth.types';

/**
 * Resolves the session cookie into a fresh User row on every request.
 * Reading the role from Postgres (rather than caching it in the session) means a
 * promotion or demotion takes effect on the user's very next request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const sessionId = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!sessionId) throw new UnauthorizedException('Not signed in');

    const userId = await this.sessions.resolve(sessionId);
    if (!userId) throw new UnauthorizedException('Session expired');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      // User row deleted while the session lived on.
      await this.sessions.destroy(sessionId);
      throw new UnauthorizedException('Account no longer exists');
    }

    req.user = user;
    req.sessionId = sessionId;
    return true;
  }
}
