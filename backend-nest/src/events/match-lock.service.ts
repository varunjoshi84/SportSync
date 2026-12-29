import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Match } from '../database/entities/match.entity';
import { MatchLock } from '../database/entities/match-lock.entity';

export const LOCK_TTL_MS = 30_000;

export interface MatchLockStatus {
  locked: boolean;
  match_id: number;
  user_id?: number;
  username?: string;
  acquired_at?: Date;
  heartbeat_at?: Date;
  expired?: boolean;
}

@Injectable()
export class MatchLockService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(MatchLock)
    private readonly lockRepository: Repository<MatchLock>,
  ) {}

  private async getDbNow(manager?: EntityManager, overrideNow?: Date): Promise<Date> {
    if (overrideNow) {
      return overrideNow;
    }
    const runner = manager ?? this.dataSource;
    const rows = (await runner.query('SELECT NOW() AS db_now')) as Array<{ db_now: Date | string }>;
    const raw = rows[0]?.db_now;
    return raw instanceof Date ? raw : new Date(raw);
  }

  async acquireLock(
    matchId: number,
    userId: number,
    options: { takeover?: boolean; now?: Date } = {},
  ): Promise<MatchLock> {
    return this.dataSource.transaction(async (manager) => {
      const now = await this.getDbNow(manager, options.now);

      const match = await manager
        .getRepository(Match)
        .createQueryBuilder('m')
        .setLock('pessimistic_write')
        .where('m.id = :id', { id: matchId })
        .getOne();

      if (!match) {
        throw new NotFoundException(`Match ${matchId} not found`);
      }

      const lockRepo = manager.getRepository(MatchLock);
      const existing = await lockRepo.findOne({
        where: { match_id: matchId },
        relations: ['user'],
      });

      if (!existing) {
        const created = lockRepo.create({
          match_id: matchId,
          user_id: userId,
          acquired_at: now,
          heartbeat_at: now,
        });
        return lockRepo.save(created);
      }

      if (existing.user_id === userId) {
        existing.heartbeat_at = now;
        return lockRepo.save(existing);
      }

      const isExpired = now.getTime() - existing.heartbeat_at.getTime() > LOCK_TTL_MS;
      if (!isExpired && !options.takeover) {
        const holder = existing.user?.username ?? `user #${existing.user_id}`;
        throw new ConflictException(
          `Match ${matchId} is currently locked by ${holder}. Wait for release/expiry (30s) or use admin takeover.`,
        );
      }

      existing.user_id = userId;
      existing.acquired_at = now;
      existing.heartbeat_at = now;
      return lockRepo.save(existing);
    });
  }

  async heartbeat(
    matchId: number,
    userId: number,
    overrideNow?: Date,
  ): Promise<MatchLock> {
    return this.dataSource.transaction(async (manager) => {
      const now = await this.getDbNow(manager, overrideNow);
      const lockRepo = manager.getRepository(MatchLock);
      const lock = await lockRepo.findOne({
        where: { match_id: matchId },
      });

      if (!lock) {
        throw new ForbiddenException(
          `No active lock on match ${matchId}. Acquire the lock first via POST /api/matches/${matchId}/lock.`,
        );
      }

      if (lock.user_id !== userId) {
        throw new ConflictException(
          `Match ${matchId} is locked by another scorer. You cannot refresh this lock.`,
        );
      }

      if (now.getTime() - lock.heartbeat_at.getTime() > LOCK_TTL_MS) {
        throw new ConflictException(
          `Your lock on match ${matchId} has expired after 30s without a heartbeat. Re-acquire it via POST /api/matches/${matchId}/lock.`,
        );
      }

      lock.heartbeat_at = now;
      return lockRepo.save(lock);
    });
  }

  async releaseLock(
    matchId: number,
    userId: number,
    isAdmin = false,
  ): Promise<{ released: boolean }> {
    const lock = await this.lockRepository.findOne({
      where: { match_id: matchId },
    });
    if (!lock) {
      return { released: false };
    }

    if (lock.user_id !== userId && !isAdmin) {
      throw new ForbiddenException(
        `Only the lock holder or an admin can release the lock on match ${matchId}.`,
      );
    }

    await this.lockRepository.delete({ match_id: matchId });
    return { released: true };
  }

  async getLockStatus(
    matchId: number,
    overrideNow?: Date,
  ): Promise<MatchLockStatus> {
    const now = await this.getDbNow(undefined, overrideNow);
    const lock = await this.lockRepository.findOne({
      where: { match_id: matchId },
      relations: ['user'],
    });
    if (!lock) {
      return { locked: false, match_id: matchId };
    }

    const expired = now.getTime() - lock.heartbeat_at.getTime() > LOCK_TTL_MS;
    return {
      locked: !expired,
      match_id: matchId,
      user_id: lock.user_id,
      username: lock.user?.username,
      acquired_at: lock.acquired_at,
      heartbeat_at: lock.heartbeat_at,
      expired,
    };
  }

  async assertActiveLockInTx(
    manager: EntityManager,
    matchId: number,
    userId: number,
    overrideNow?: Date,
  ): Promise<void> {
    const now = await this.getDbNow(manager, overrideNow);
    const lock = await manager.getRepository(MatchLock).findOne({
      where: { match_id: matchId },
      relations: ['user'],
    });

    if (!lock) {
      throw new ForbiddenException(
        `You must acquire the match lock before scoring (POST /api/matches/${matchId}/lock).`,
      );
    }

    if (lock.user_id !== userId) {
      const holder = lock.user?.username ?? `user #${lock.user_id}`;
      throw new ConflictException(
        `Match ${matchId} is currently locked by ${holder}. Only the lock holder can submit or void events.`,
      );
    }

    if (now.getTime() - lock.heartbeat_at.getTime() > LOCK_TTL_MS) {
      throw new ConflictException(
        `Your lock on match ${matchId} expired after 30s without a heartbeat. Re-acquire the lock before scoring.`,
      );
    }
  }
}
