import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import {
  Role,
  listUsersQuerySchema,
  updateRoleBodySchema,
  type ListUsersQuery,
  type ListUsersResponse,
  type UpdateRoleBody,
} from '@enigm/shared';
import { Prisma, type User } from '@enigm/db';
import { PrismaService } from '../prisma/prisma.service';
import { SessionService } from '../auth/session.service';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { toPublicUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

/** Owner-only. Every route here is behind @Roles(Role.OWNER). */
@Controller('admin')
@Roles(Role.OWNER)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  @Get('users')
  async listUsers(
    @Query(new ZodValidationPipe(listUsersQuerySchema)) query: ListUsersQuery,
  ): Promise<ListUsersResponse> {
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { globalRole: query.role } : {}),
      ...(query.search
        ? {
            OR: [
              { username: { contains: query.search, mode: 'insensitive' } },
              { globalName: { contains: query.search, mode: 'insensitive' } },
              { discordId: { contains: query.search } },
            ],
          }
        : {}),
    };

    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: [{ globalRole: 'asc' }, { username: 'asc' }],
        take: query.take,
        skip: query.skip,
      }),
      this.prisma.user.count({ where }),
    ]);

    return { users: users.map(toPublicUser), total };
  }

  /**
   * Promote to GAME_MASTER or demote to PLAYER.
   * OWNER is not assignable here by design: it comes from OWNER_DISCORD_ID.
   */
  @Patch('users/:id/role')
  async updateRole(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRoleBodySchema)) body: UpdateRoleBody,
    @CurrentUser() actor: User,
  ) {
    if (id === actor.id) {
      throw new BadRequestException('You cannot change your own role');
    }

    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('User not found');
    if (target.globalRole === Role.OWNER) {
      throw new BadRequestException('The owner role is set by OWNER_DISCORD_ID and cannot be changed here');
    }
    if (target.globalRole === body.role) return toPublicUser(target);

    const updated = await this.prisma.user.update({
      where: { id },
      data: { globalRole: body.role },
    });

    // Kill their sessions so the old privileges cannot outlive the demotion.
    await this.sessions.destroyAllForUser(id);

    return toPublicUser(updated);
  }
}
