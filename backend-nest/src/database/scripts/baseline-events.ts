import { DataSource } from 'typeorm';
import { AppDataSource } from '../data-source';
import { Match, MatchSport } from '../entities/match.entity';
import { MatchEvent } from '../entities/match-event.entity';
import {
  BaselineSnapshotPayload,
  oversDecimalToLegalBalls,
} from '../../events/event-types';

export function buildBaselinePayload(match: Match): BaselineSnapshotPayload {
  if (match.sport === MatchSport.CRICKET) {
    return {
      sport: 'cricket',
      team1: {
        runs: match.team1_score ?? 0,
        wickets: match.team1_wickets ?? 0,
        legalBalls: oversDecimalToLegalBalls(match.team1_overs ?? 0),
      },
      team2: {
        runs: match.team2_score ?? 0,
        wickets: match.team2_wickets ?? 0,
        legalBalls: oversDecimalToLegalBalls(match.team2_overs ?? 0),
      },
      currentPeriod:
        (match.team2_score ?? 0) > 0 ||
        (match.team2_wickets ?? 0) > 0 ||
        Number(match.team2_overs ?? 0) > 0
          ? 2
          : 1,
    };
  }

  return {
    sport: 'football',
    team1: {
      score: match.team1_score ?? 0,
      shots: match.team1_shots ?? 0,
      possession: match.team1_possession ?? 50,
    },
    team2: {
      score: match.team2_score ?? 0,
      shots: match.team2_shots ?? 0,
      possession: match.team2_possession ?? 50,
    },
    currentPeriod: 1,
  };
}

export async function runBaselineMigration(customDataSource?: DataSource): Promise<{
  processed: number;
  migrated: number;
  skipped: number;
}> {
  const ds = customDataSource ?? AppDataSource;
  const shouldManageLifecycle = !customDataSource && !ds.isInitialized;
  if (shouldManageLifecycle || !ds.isInitialized) {
    await ds.initialize();
  }
  let processed = 0;
  let migrated = 0;
  let skipped = 0;

  try {
    const matches = await ds.getRepository(Match).find({
      order: { id: 'ASC' },
    });

    for (const match of matches) {
      processed += 1;
      await ds.transaction(async (manager) => {
        const lockedMatch = await manager
          .getRepository(Match)
          .createQueryBuilder('m')
          .setLock('pessimistic_write')
          .where('m.id = :id', { id: match.id })
          .getOne();

        if (!lockedMatch) {
          skipped += 1;
          return;
        }

        const existingCount = await manager
          .getRepository(MatchEvent)
          .count({ where: { match_id: lockedMatch.id } });

        if (existingCount > 0) {
          skipped += 1;
          return;
        }

        const payload = buildBaselinePayload(lockedMatch);
        const eventRepo = manager.getRepository(MatchEvent);
        const baselineEvent = eventRepo.create({
          match_id: lockedMatch.id,
          period: payload.currentPeriod ?? 1,
          seq: 1,
          client_event_id: null,
          type: 'baseline_snapshot',
          payload: payload as unknown as Record<string, unknown>,
          created_by: null,
        });
        await eventRepo.save(baselineEvent);
        migrated += 1;
      });
    }
  } finally {
    if (shouldManageLifecycle && ds.isInitialized) {
      await ds.destroy();
    }
  }

  return { processed, migrated, skipped };
}

if (require.main === module) {
  runBaselineMigration()
    .then((summary) => {
      console.log(
        `Baseline migration complete: processed=${summary.processed}, migrated=${summary.migrated}, skipped=${summary.skipped}`,
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error('Baseline migration failed:', err);
      process.exit(1);
    });
}
