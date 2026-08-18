import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import { env } from '../config/env';

/**
 * Sessions live in Redis, never in process memory: the API stays stateless so a
 * second container can be added without touching auth (README §8.5), and a
 * session can be revoked instantly.
 */
@Injectable()
export class SessionService {
  private readonly ttlSeconds = env.SESSION_TTL_DAYS * 24 * 60 * 60;

  constructor(private readonly redis: RedisService) {}

  private sessionKey(sessionId: string): string {
    return `session:${sessionId}`;
  }

  /** Index of a user's sessions, so a demotion can kill every one of them. */
  private userKey(userId: string): string {
    return `user_sessions:${userId}`;
  }

  async create(userId: string): Promise<string> {
    const sessionId = randomBytes(32).toString('base64url');
    await this.redis
      .multi()
      .set(this.sessionKey(sessionId), userId, 'EX', this.ttlSeconds)
      .sadd(this.userKey(userId), sessionId)
      .expire(this.userKey(userId), this.ttlSeconds)
      .exec();
    return sessionId;
  }

  /** Returns the user id and slides the expiry forward. */
  async resolve(sessionId: string): Promise<string | null> {
    const userId = await this.redis.get(this.sessionKey(sessionId));
    if (!userId) return null;
    await this.redis.expire(this.sessionKey(sessionId), this.ttlSeconds);
    return userId;
  }

  async destroy(sessionId: string): Promise<void> {
    const userId = await this.redis.get(this.sessionKey(sessionId));
    const tx = this.redis.multi().del(this.sessionKey(sessionId));
    if (userId) tx.srem(this.userKey(userId), sessionId);
    await tx.exec();
  }

  /** Called when a role changes, so the old privileges cannot outlive it. */
  async destroyAllForUser(userId: string): Promise<number> {
    const sessionIds = await this.redis.smembers(this.userKey(userId));
    if (sessionIds.length === 0) return 0;
    await this.redis
      .multi()
      .del(...sessionIds.map((id) => this.sessionKey(id)))
      .del(this.userKey(userId))
      .exec();
    return sessionIds.length;
  }

  get ttl(): number {
    return this.ttlSeconds;
  }
}
