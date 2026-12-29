import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../database/entities/user.entity';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { Player } from '../database/entities/player.entity';
import { Favorite } from '../database/entities/favorite.entity';
import { News } from '../database/entities/news.entity';
import { Feedback } from '../database/entities/feedback.entity';
import { Subscription } from '../database/entities/subscription.entity';
import { Tournament } from '../database/entities/tournament.entity';
import { Venue } from '../database/entities/venue.entity';
import { MatchOfficial } from '../database/entities/match-official.entity';
import { MatchSquad, TeamSide } from '../database/entities/match-squad.entity';
import { MatchToss } from '../database/entities/match-toss.entity';
import { Innings } from '../database/entities/innings.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { MatchLock } from '../database/entities/match-lock.entity';
import { EventsModule } from './events.module';
import { EventsService } from './events.service';
import { MatchLockService, LOCK_TTL_MS } from './match-lock.service';
import { runBaselineMigration } from '../database/scripts/baseline-events';
import { InitialSchema1700000000001 } from '../database/migrations/1700000000001-InitialSchema';
import { Phase1EventModel1700000000002 } from '../database/migrations/1700000000002-Phase1EventModel';
import { Phase2aMatchLocks1700000000003 } from '../database/migrations/1700000000003-Phase2aMatchLocks';

const TEST_DB_HOST = process.env.TEST_DB_HOST || 'localhost';
const TEST_DB_PORT = parseInt(process.env.TEST_DB_PORT || '5432', 10);
const TEST_DB_USER = process.env.TEST_DB_USER || process.env.USER || 'postgres';
const TEST_DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
const TEST_DB_NAME = process.env.TEST_DB_NAME || 'sportsync_test';

describe('Postgres Integration: Events & Match Locks', () => {
  let dataSource: DataSource;
  let eventsService: EventsService;
  let lockService: MatchLockService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: TEST_DB_HOST,
          port: TEST_DB_PORT,
          username: TEST_DB_USER,
          password: TEST_DB_PASSWORD,
          database: TEST_DB_NAME,
          entities: [
            User,
            Match,
            Player,
            Favorite,
            News,
            Feedback,
            Subscription,
            Tournament,
            Venue,
            MatchOfficial,
            MatchSquad,
            MatchToss,
            Innings,
            MatchEvent,
            MatchLock,
          ],
          migrations: [
            InitialSchema1700000000001,
            Phase1EventModel1700000000002,
            Phase2aMatchLocks1700000000003,
          ],
          synchronize: false,
        }),
        EventsModule,
      ],
    }).compile();

    dataSource = moduleRef.get(DataSource);
    eventsService = moduleRef.get(EventsService);
    lockService = moduleRef.get(MatchLockService);

    await dataSource.runMigrations();
  }, 30000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "match_locks", "match_events", "match_squads", "players", "matches", "users" RESTART IDENTITY CASCADE',
    );
  });

  async function seedMatchWithPlayingXi() {
    const userRepo = dataSource.getRepository(User);
    const admin1 = await userRepo.save(
      userRepo.create({
        username: 'scorer1',
        email: 'scorer1@test.local',
        password: 'hash',
        role: UserRole.ADMIN,
        account_type: UserRole.ADMIN,
        is_verified: true,
      }),
    );
    const admin2 = await userRepo.save(
      userRepo.create({
        username: 'scorer2',
        email: 'scorer2@test.local',
        password: 'hash',
        role: UserRole.ADMIN,
        account_type: UserRole.ADMIN,
        is_verified: true,
      }),
    );

    const matchRepo = dataSource.getRepository(Match);
    const match = await matchRepo.save(
      matchRepo.create({
        sport: MatchSport.CRICKET,
        team1: 'India',
        team2: 'Australia',
        status: MatchStatus.LIVE,
        overs_limit: 20,
      }),
    );

    const playerRepo = dataSource.getRepository(Player);
    const p1 = await playerRepo.save(
      playerRepo.create({ match_id: match.id, team: 'India', name: 'Rohit', role: 'Batter', sport: 'cricket' }),
    );
    const p2 = await playerRepo.save(
      playerRepo.create({ match_id: match.id, team: 'India', name: 'Virat', role: 'Batter', sport: 'cricket' }),
    );
    const b1 = await playerRepo.save(
      playerRepo.create({ match_id: match.id, team: 'Australia', name: 'Starc', role: 'Bowler', sport: 'cricket' }),
    );
    const bench = await playerRepo.save(
      playerRepo.create({ match_id: match.id, team: 'India', name: 'BenchPlayer', role: 'Batter', sport: 'cricket' }),
    );

    const squadRepo = dataSource.getRepository(MatchSquad);
    await squadRepo.save([
      squadRepo.create({ match_id: match.id, player_id: p1.id, team_side: TeamSide.TEAM1, is_playing_xi: true }),
      squadRepo.create({ match_id: match.id, player_id: p2.id, team_side: TeamSide.TEAM1, is_playing_xi: true }),
      squadRepo.create({ match_id: match.id, player_id: b1.id, team_side: TeamSide.TEAM2, is_playing_xi: true }),
      squadRepo.create({ match_id: match.id, player_id: bench.id, team_side: TeamSide.TEAM1, is_playing_xi: false }),
    ]);

    return { admin1, admin2, match, p1, p2, b1, bench };
  }

  it('20 parallel appendEvent calls produce seq 1..20 with no gaps or duplicates', async () => {
    const { admin1, match, p1, p2, b1 } = await seedMatchWithPlayingXi();
    await lockService.acquireLock(match.id, admin1.id);

    const calls = Array.from({ length: 20 }, (_, i) =>
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin1.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: p1.id,
          nonStrikerId: p2.id,
          bowlerId: b1.id,
          runsOffBat: 1,
        },
        clientEventId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      }),
    );

    const results = await Promise.all(calls);
    const seqs = results.map((r) => r.event.seq).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const updatedMatch = await dataSource.getRepository(Match).findOneByOrFail({ id: match.id });
    expect(updatedMatch.team1_score).toBe(20);
    expect(Number(updatedMatch.team1_overs)).toBe(3.2);
  });

  it('ignores duplicate client_event_id and excludes voided events from state', async () => {
    const { admin1, match, p1, p2, b1 } = await seedMatchWithPlayingXi();
    await lockService.acquireLock(match.id, admin1.id);

    const clientUuid = '22222222-2222-4222-8222-222222222222';
    const first = await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      clientEventId: clientUuid,
      createdBy: admin1.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: p1.id,
        nonStrikerId: p2.id,
        bowlerId: b1.id,
        runsOffBat: 6,
      },
    });
    expect(first.duplicate).toBe(false);

    const dup = await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      clientEventId: clientUuid,
      createdBy: admin1.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: p1.id,
        nonStrikerId: p2.id,
        bowlerId: b1.id,
        runsOffBat: 6,
      },
    });
    expect(dup.duplicate).toBe(true);
    expect(dup.event.id).toBe(first.event.id);

    const voided = await eventsService.voidEvent(
      match.id,
      first.event.id,
      admin1.id,
      'Wrong button pressed',
      { requireLock: true },
    );
    expect(voided.event.voided_at).not.toBeNull();
    expect(voided.state.sport).toBe('cricket');
    if (voided.state.sport === 'cricket') {
      expect(voided.state.team1.runs).toBe(0);
    }

    const updatedMatch = await dataSource.getRepository(Match).findOneByOrFail({ id: match.id });
    expect(updatedMatch.team1_score).toBe(0);
  });

  it('baseline script run twice creates no duplicate baseline events', async () => {
    const matchRepo = dataSource.getRepository(Match);
    await matchRepo.save(
      matchRepo.create({
        sport: MatchSport.CRICKET,
        team1: 'IND',
        team2: 'ENG',
        team1_score: 145,
        team1_wickets: 4,
        team1_overs: 12.3,
        status: MatchStatus.LIVE,
      }),
    );

    const firstRun = await runBaselineMigration(dataSource);
    expect(firstRun.migrated).toBe(1);
    expect(firstRun.skipped).toBe(0);

    const secondRun = await runBaselineMigration(dataSource);
    expect(secondRun.migrated).toBe(0);
    expect(secondRun.skipped).toBe(1);

    const count = await dataSource.getRepository(MatchEvent).count();
    expect(count).toBe(1);
  });

  it('rejects delivery after innings complete and rejects bench players not in Playing XI', async () => {
    const { admin1, match, p1, p2, b1, bench } = await seedMatchWithPlayingXi();
    await lockService.acquireLock(match.id, admin1.id);

    await expect(
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin1.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: bench.id,
          nonStrikerId: p2.id,
          bowlerId: b1.id,
          runsOffBat: 1,
        },
      }),
    ).rejects.toThrow(BadRequestException);

    await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'innings_start',
      createdBy: admin1.id,
      requireLock: true,
      payload: {
        inningsNumber: 1,
        battingSide: 'team1',
        bowlingSide: 'team2',
        oversLimit: 20,
      },
    });
    await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'innings_end',
      createdBy: admin1.id,
      requireLock: true,
      payload: { inningsNumber: 1, reason: 'declared' },
    });

    await expect(
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin1.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: p1.id,
          nonStrikerId: p2.id,
          bowlerId: b1.id,
          runsOffBat: 4,
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces single-writer lock, 30s expiry, and admin takeover', async () => {
    const { admin1, admin2, match, p1, p2, b1 } = await seedMatchWithPlayingXi();

    // Rejects scoring without lock
    await expect(
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin1.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: p1.id,
          nonStrikerId: p2.id,
          bowlerId: b1.id,
          runsOffBat: 1,
        },
      }),
    ).rejects.toThrow(ForbiddenException);

    // Admin1 acquires lock; Admin2 is blocked
    await lockService.acquireLock(match.id, admin1.id);
    await expect(lockService.acquireLock(match.id, admin2.id)).rejects.toThrow(
      ConflictException,
    );

    // Admin2 cannot score while Admin1 holds lock
    await expect(
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin2.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: p1.id,
          nonStrikerId: p2.id,
          bowlerId: b1.id,
          runsOffBat: 1,
        },
      }),
    ).rejects.toThrow(ConflictException);

    // Simulate >30s expiry using injectable time (no sleep)
    const future = new Date(Date.now() + LOCK_TTL_MS + 1000);
    // Heartbeat on expired lock must fail, not re-acquire
    await expect(
      lockService.heartbeat(match.id, admin1.id, future),
    ).rejects.toThrow(ConflictException);

    const acquiredAfterExpiry = await lockService.acquireLock(match.id, admin2.id, {
      now: future,
    });
    expect(acquiredAfterExpiry.user_id).toBe(admin2.id);

    // Admin1 takes over active lock
    const takenOver = await lockService.acquireLock(match.id, admin1.id, {
      takeover: true,
    });
    expect(takenOver.user_id).toBe(admin1.id);
  });

  it('allows voiding only the most recent non-voided event and updates matches projection in same tx', async () => {
    const { admin1, match, p1, p2, b1 } = await seedMatchWithPlayingXi();
    await lockService.acquireLock(match.id, admin1.id);

    const ev1 = await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      createdBy: admin1.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: p1.id,
        nonStrikerId: p2.id,
        bowlerId: b1.id,
        runsOffBat: 4,
      },
    });

    const ev2 = await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      createdBy: admin1.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: p1.id,
        nonStrikerId: p2.id,
        bowlerId: b1.id,
        runsOffBat: 0,
        wicket: { kind: 'bowled', outPlayerId: p1.id },
      },
    });

    // Cannot void older event ev1 while ev2 is active
    await expect(
      eventsService.voidEvent(match.id, ev1.event.id, admin1.id, 'Attempt older void', {
        requireLock: true,
      }),
    ).rejects.toThrow(ConflictException);

    // Voiding latest event ev2 succeeds and reverts score/wickets/overs in matches table
    await eventsService.voidEvent(match.id, ev2.event.id, admin1.id, 'Undo wicket', {
      requireLock: true,
    });

    const projected = await dataSource.getRepository(Match).findOneByOrFail({ id: match.id });
    expect(projected.team1_score).toBe(4);
    expect(projected.team1_wickets).toBe(0);
    expect(Number(projected.team1_overs)).toBe(0.1);
  });

  it('rejects bowler from batting team with actionable 4xx message', async () => {
    const { admin1, match, p1, p2 } = await seedMatchWithPlayingXi();
    await lockService.acquireLock(match.id, admin1.id);

    await expect(
      eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin1.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: p1.id,
          nonStrikerId: p2.id,
          bowlerId: p1.id, // p1 is on team1, not fielding team2
          runsOffBat: 0,
        },
      }),
    ).rejects.toThrow(/playing XI for the fielding team/);
  });
});
