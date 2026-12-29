import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EventsService } from './events.service';
import { MatchLockService } from './match-lock.service';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { buildBaselinePayload } from '../database/scripts/baseline-events';

describe('EventsService & Baseline', () => {
  it('builds baseline_snapshot payload for cricket with 12.3 overs -> 75 balls', () => {
    const match = {
      id: 1,
      sport: MatchSport.CRICKET,
      team1_score: 105,
      team1_wickets: 2,
      team1_overs: 12.3,
      team2_score: 0,
      team2_wickets: 0,
      team2_overs: 0,
    } as Match;

    const payload = buildBaselinePayload(match);
    expect(payload.sport).toBe('cricket');
    expect(payload.team1.legalBalls).toBe(75);
    expect(payload.team1.runs).toBe(105);
    expect(payload.team1.wickets).toBe(2);
  });

  it('builds baseline_snapshot payload for football preserving shots & possession', () => {
    const match = {
      id: 2,
      sport: MatchSport.FOOTBALL,
      team1_score: 2,
      team2_score: 1,
      team1_shots: 14,
      team2_shots: 7,
      team1_possession: 61,
      team2_possession: 39,
    } as Match;

    const payload = buildBaselinePayload(match);
    expect(payload.sport).toBe('football');
    expect(payload.team1).toEqual({ score: 2, shots: 14, possession: 61 });
    expect(payload.team2).toEqual({ score: 1, shots: 7, possession: 39 });
  });

  it('appends event inside locked transaction and projects match score', async () => {
    const mockMatch: Partial<Match> = {
      id: 10,
      sport: MatchSport.CRICKET,
      status: MatchStatus.LIVE,
      team1_score: 0,
      team2_score: 0,
      team1_wickets: 0,
      team2_wickets: 0,
      team1_overs: 0,
      team2_overs: 0,
      overs_limit: 20,
    };

    const savedEvents: MatchEvent[] = [];

    const matchQb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(mockMatch),
    };
    const maxSeqQb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ maxSeq: 0 }),
    };

    const txMatchRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(matchQb),
      save: jest.fn().mockImplementation(async (m) => m),
    };
    const txEventRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      createQueryBuilder: jest.fn().mockReturnValue(maxSeqQb),
      create: jest.fn().mockImplementation((data) => ({ id: 'ev-1', ...data })),
      save: jest.fn().mockImplementation(async (ev) => {
        savedEvents.push(ev);
        return ev;
      }),
      find: jest.fn().mockImplementation(async () => savedEvents),
    };

    const mockManager = {
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity === Match) return txMatchRepo;
        if (entity === MatchEvent) return txEventRepo;
        return null;
      }),
    };

    const mockDataSource = {
      transaction: jest.fn().mockImplementation(async (cb) => cb(mockManager)),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        EventsService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: getRepositoryToken(Match), useValue: {} },
        { provide: getRepositoryToken(MatchEvent), useValue: {} },
        { provide: MatchLockService, useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(EventsService);
    const result = await service.appendEvent({
      matchId: 10,
      period: 1,
      type: 'delivery',
      validateRules: false,
      clientEventId: '11111111-1111-4111-8111-111111111111',
      payload: {
        battingSide: 'team1',
        batterId: 'p1',
        nonStrikerId: 'p2',
        bowlerId: 'b1',
        runsOffBat: 6,
      },
    });

    expect(matchQb.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(result.duplicate).toBe(false);
    expect(result.event.seq).toBe(1);
    expect(mockMatch.team1_score).toBe(6);
    expect(mockMatch.team1_overs).toBe(0.1);
  });
});
