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
import { MatchToss, TossDecision } from '../database/entities/match-toss.entity';
import { Innings } from '../database/entities/innings.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { MatchLock } from '../database/entities/match-lock.entity';
import { EventsModule } from './events.module';
import { EventsService } from './events.service';
import { MatchLockService } from './match-lock.service';
import { MatchSetupService } from './match-setup.service';
import { runBaselineMigration } from '../database/scripts/baseline-events';
import { InitialSchema1700000000001 } from '../database/migrations/1700000000001-InitialSchema';
import { Phase1EventModel1700000000002 } from '../database/migrations/1700000000002-Phase1EventModel';
import { Phase2aMatchLocks1700000000003 } from '../database/migrations/1700000000003-Phase2aMatchLocks';

const TEST_DB_HOST = process.env.TEST_DB_HOST || 'localhost';
const TEST_DB_PORT = parseInt(process.env.TEST_DB_PORT || '5432', 10);
const TEST_DB_USER = process.env.TEST_DB_USER || process.env.USER || 'postgres';
const TEST_DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
const TEST_DB_NAME = process.env.TEST_DB_NAME || 'sportsync_test';

describe('Postgres Integration: 2a Void Fixes & 2b-0 Match Setup API', () => {
  let dataSource: DataSource;
  let eventsService: EventsService;
  let lockService: MatchLockService;
  let setupService: MatchSetupService;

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
    setupService = moduleRef.get(MatchSetupService);

    await dataSource.runMigrations();
  }, 30000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "match_toss", "match_locks", "match_events", "match_squads", "players", "matches", "users" RESTART IDENTITY CASCADE',
    );
  });

  async function seedFullCricketRoster(oversLimit = 20) {
    const admin = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        username: 'admin_setup',
        email: 'admin_setup@test.local',
        password: 'hash',
        role: UserRole.ADMIN,
        account_type: UserRole.ADMIN,
        is_verified: true,
      }),
    );

    const match = await dataSource.getRepository(Match).save(
      dataSource.getRepository(Match).create({
        sport: MatchSport.CRICKET,
        team1: 'India',
        team2: 'Australia',
        status: MatchStatus.LIVE,
        overs_limit: oversLimit,
      }),
    );

    const playerRepo = dataSource.getRepository(Player);
    const team1Players: Player[] = [];
    const team2Players: Player[] = [];

    for (let i = 1; i <= 12; i += 1) {
      team1Players.push(
        await playerRepo.save(
          playerRepo.create({
            match_id: match.id,
            team: 'India',
            name: `IND_P${i}`,
            role: i <= 6 ? 'Batter' : 'Bowler',
            sport: 'cricket',
          }),
        ),
      );
      team2Players.push(
        await playerRepo.save(
          playerRepo.create({
            match_id: match.id,
            team: 'Australia',
            name: `AUS_P${i}`,
            role: i <= 6 ? 'Batter' : 'Bowler',
            sport: 'cricket',
          }),
        ),
      );
    }

    return { admin, match, team1Players, team2Players };
  }

  it('rejects voiding baseline_snapshot with 409', async () => {
    const { admin, match } = await seedFullCricketRoster();
    await runBaselineMigration(dataSource);
    await lockService.acquireLock(match.id, admin.id);

    const baseline = await dataSource
      .getRepository(MatchEvent)
      .findOneByOrFail({ match_id: match.id, type: 'baseline_snapshot' });

    await expect(
      eventsService.voidEvent(match.id, baseline.id, admin.id, 'Try void baseline', {
        requireLock: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('voids delivery and auto-created innings_end together in one transaction', async () => {
    const { admin, match, team1Players, team2Players } = await seedFullCricketRoster(1);
    await lockService.acquireLock(match.id, admin.id);

    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM1,
      players: team1Players.slice(0, 11).map((p, idx) => ({
        player_id: p.id,
        batting_order: idx + 1,
        is_captain: idx === 0,
        is_wicketkeeper: idx === 1,
      })),
    });
    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM2,
      players: team2Players.slice(0, 11).map((p, idx) => ({
        player_id: p.id,
        batting_order: idx + 1,
      })),
    });
    await setupService.setToss(match.id, admin.id, {
      won_by_side: TeamSide.TEAM1,
      decision: TossDecision.BAT,
    });
    await setupService.setOpening(match.id, admin.id, {
      striker_id: team1Players[0].id,
      non_striker_id: team1Players[1].id,
      bowler_id: team2Players[10].id,
    });

    let lastDeliveryId = '';
    for (let i = 0; i < 6; i += 1) {
      const res = await eventsService.appendEvent({
        matchId: match.id,
        period: 1,
        type: 'delivery',
        createdBy: admin.id,
        requireLock: true,
        payload: {
          battingSide: 'team1',
          batterId: team1Players[0].id,
          nonStrikerId: team1Players[1].id,
          bowlerId: team2Players[10].id,
          runsOffBat: 1,
        },
      });
      lastDeliveryId = res.event.id;
    }

    const completedState = await eventsService.getDerivedState(match.id);
    expect(completedState.sport).toBe('cricket');
    if (completedState.sport === 'cricket') {
      expect(completedState.innings[1].isCompleted).toBe(true);
    }

    // Void the 6th delivery: should void both the auto-created innings_end and the 6th delivery
    const afterVoid = await eventsService.voidEvent(
      match.id,
      lastDeliveryId,
      admin.id,
      'Misclicked 6th ball',
      { requireLock: true },
    );

    expect(afterVoid.state.sport).toBe('cricket');
    if (afterVoid.state.sport === 'cricket') {
      expect(afterVoid.state.innings[1].isCompleted).toBe(false);
      expect(afterVoid.state.innings[1].overs).toBe('0.5');
      expect(afterVoid.state.innings[1].runs).toBe(5);
    }
  });

  it('requires lock and validates playing XI, toss, opening, and blocks edits after play starts', async () => {
    const { admin, match, team1Players, team2Players } = await seedFullCricketRoster();

    // Lock required
    await expect(
      setupService.setToss(match.id, admin.id, {
        won_by_side: TeamSide.TEAM1,
        decision: TossDecision.BAT,
      }),
    ).rejects.toThrow(ForbiddenException);

    await lockService.acquireLock(match.id, admin.id);

    // Validation: cricket XI != 11
    await expect(
      setupService.setPlayingXi(match.id, admin.id, {
        side: TeamSide.TEAM1,
        players: team1Players.slice(0, 10).map((p) => ({ player_id: p.id })),
      }),
    ).rejects.toThrow(BadRequestException);

    // Validation: two captains
    await expect(
      setupService.setPlayingXi(match.id, admin.id, {
        side: TeamSide.TEAM1,
        players: team1Players.slice(0, 11).map((p, idx) => ({
          player_id: p.id,
          is_captain: idx < 2,
        })),
      }),
    ).rejects.toThrow(/captain/i);

    // Validation: batting order gap
    await expect(
      setupService.setPlayingXi(match.id, admin.id, {
        side: TeamSide.TEAM1,
        players: team1Players.slice(0, 11).map((p, idx) => ({
          player_id: p.id,
          batting_order: idx === 10 ? 12 : idx + 1,
        })),
      }),
    ).rejects.toThrow(/gaps or duplicates/i);

    // Validation: wrong team player
    await expect(
      setupService.setPlayingXi(match.id, admin.id, {
        side: TeamSide.TEAM1,
        players: [...team1Players.slice(0, 10), team2Players[0]].map((p) => ({
          player_id: p.id,
        })),
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid XIs
    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM1,
      players: team1Players.slice(0, 11).map((p, idx) => ({
        player_id: p.id,
        batting_order: idx + 1,
        is_captain: idx === 0,
        is_wicketkeeper: idx === 1,
      })),
    });
    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM2,
      players: team2Players.slice(0, 11).map((p, idx) => ({
        player_id: p.id,
        batting_order: idx + 1,
      })),
    });

    // Invalid toss decision for cricket
    await expect(
      setupService.setToss(match.id, admin.id, {
        won_by_side: TeamSide.TEAM1,
        decision: TossDecision.KICKOFF,
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid toss, then replaced before play starts
    await setupService.setToss(match.id, admin.id, {
      won_by_side: TeamSide.TEAM1,
      decision: TossDecision.BOWL,
    });
    const replacedToss = await setupService.setToss(match.id, admin.id, {
      won_by_side: TeamSide.TEAM1,
      decision: TossDecision.BAT,
    });
    expect(replacedToss.decision).toBe(TossDecision.BAT);

    // Invalid opening: same striker & non-striker
    await expect(
      setupService.setOpening(match.id, admin.id, {
        striker_id: team1Players[0].id,
        non_striker_id: team1Players[0].id,
        bowler_id: team2Players[10].id,
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid opening (stored as event and undoable)
    const opening = await setupService.setOpening(match.id, admin.id, {
      striker_id: team1Players[0].id,
      non_striker_id: team1Players[1].id,
      bowler_id: team2Players[10].id,
    });
    expect(opening.event.type).toBe('opening');

    // Record first delivery
    await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      createdBy: admin.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: team1Players[0].id,
        nonStrikerId: team1Players[1].id,
        bowlerId: team2Players[10].id,
        runsOffBat: 4,
      },
    });

    // Setup blocked once play has started
    await expect(
      setupService.setToss(match.id, admin.id, {
        won_by_side: TeamSide.TEAM2,
        decision: TossDecision.BAT,
      }),
    ).rejects.toThrow(ConflictException);

    await expect(
      setupService.setPlayingXi(match.id, admin.id, {
        side: TeamSide.TEAM1,
        players: team1Players.slice(0, 11).map((p) => ({ player_id: p.id })),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('baseline match with needsSetup=true becomes scorable after setOpening', async () => {
    const { admin, match, team1Players, team2Players } = await seedFullCricketRoster();
    match.team1_score = 95;
    match.team1_wickets = 2;
    match.team1_overs = 12.3;
    await dataSource.getRepository(Match).save(match);

    await runBaselineMigration(dataSource);
    const beforeSetup = await eventsService.getDerivedState(match.id);
    expect(beforeSetup.sport).toBe('cricket');
    if (beforeSetup.sport === 'cricket') {
      expect(beforeSetup.needsSetup).toBe(true);
    }

    await lockService.acquireLock(match.id, admin.id);
    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM1,
      players: team1Players.slice(0, 11).map((p) => ({ player_id: p.id })),
    });
    await setupService.setPlayingXi(match.id, admin.id, {
      side: TeamSide.TEAM2,
      players: team2Players.slice(0, 11).map((p) => ({ player_id: p.id })),
    });

    await setupService.setOpening(match.id, admin.id, {
      innings_number: 1,
      batting_side: TeamSide.TEAM1,
      striker_id: team1Players[2].id,
      non_striker_id: team1Players[3].id,
      bowler_id: team2Players[9].id,
    });

    const afterOpening = await eventsService.getDerivedState(match.id);
    if (afterOpening.sport === 'cricket') {
      expect(afterOpening.needsSetup).toBe(false);
      expect(afterOpening.team1.runs).toBe(95);
      expect(afterOpening.team1.legalBalls).toBe(75);
    }

    const delivery = await eventsService.appendEvent({
      matchId: match.id,
      period: 1,
      type: 'delivery',
      createdBy: admin.id,
      requireLock: true,
      payload: {
        battingSide: 'team1',
        batterId: team1Players[2].id,
        nonStrikerId: team1Players[3].id,
        bowlerId: team2Players[9].id,
        runsOffBat: 6,
      },
    });
    if (delivery.state.sport === 'cricket') {
      expect(delivery.state.team1.runs).toBe(101);
      expect(delivery.state.team1.overs).toBe('12.4');
    }
  });
});
