import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PlayersService } from './players.service';
import { Player } from '../database/entities/player.entity';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { MatchEvent } from '../database/entities/match-event.entity';

describe('PlayersService bug fixes', () => {
  function setupMockTx({
    eventCount = 0,
    playerScore = 10,
    matchScore = 50,
    failOnSaveCount = 0,
  }: {
    eventCount?: number;
    playerScore?: number;
    matchScore?: number;
    failOnSaveCount?: number;
  }) {
    const match: Partial<Match> = {
      id: 1,
      sport: MatchSport.CRICKET,
      team1: 'India',
      team2: 'Australia',
      team1_score: matchScore,
      team2_score: 0,
      status: MatchStatus.LIVE,
    };

    const player: Partial<Player> = {
      id: 5,
      match_id: 1,
      team: 'India',
      name: 'Rohit',
      role: 'Batter',
      score: playerScore,
      sport: 'cricket',
    };

    const matchQb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(match),
    };

    let saveCalls = 0;
    const txMatchRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(matchQb),
      save: jest.fn().mockImplementation(async (m) => m),
    };
    const txPlayerRepo = {
      findOne: jest.fn().mockResolvedValue(player),
      create: jest.fn().mockImplementation((d) => d),
      save: jest.fn().mockImplementation(async (p) => {
        saveCalls += 1;
        if (failOnSaveCount > 0 && saveCalls === failOnSaveCount) {
          throw new Error('DB constraint failure midway');
        }
        return { id: saveCalls, ...p };
      }),
      remove: jest.fn().mockResolvedValue(player),
    };
    const txEventRepo = {
      count: jest.fn().mockResolvedValue(eventCount),
    };

    const manager = {
      getRepository: jest.fn().mockImplementation((entity) => {
        if (entity === Match) return txMatchRepo;
        if (entity === Player) return txPlayerRepo;
        if (entity === MatchEvent) return txEventRepo;
        return null;
      }),
    };

    const dataSource = {
      transaction: jest.fn().mockImplementation(async (cb) => cb(manager)),
    };

    return { match, player, matchQb, txMatchRepo, txPlayerRepo, dataSource };
  }

  it('locks the match row inside a transaction when updating player score', async () => {
    const { match, matchQb, dataSource } = setupMockTx({
      eventCount: 0,
      playerScore: 10,
      matchScore: 50,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Player), useValue: {} },
        { provide: getRepositoryToken(Match), useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(PlayersService);
    const res = await service.updatePlayerScore(5, { score: 25 });

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(matchQb.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(res.player.score).toBe(25);
    expect(match.team1_score).toBe(65); // 50 + (25 - 10)
  });

  it('rejects PUT /players/:id/score on event-driven matches', async () => {
    const { dataSource } = setupMockTx({ eventCount: 2 });

    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Player), useValue: {} },
        { provide: getRepositoryToken(Match), useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(PlayersService);
    await expect(service.updatePlayerScore(5, { score: 30 })).rejects.toThrow(
      ConflictException,
    );
  });

  it('runs batchCreatePlayers in one transaction and does not save match if it fails midway', async () => {
    const { txMatchRepo, dataSource } = setupMockTx({
      eventCount: 0,
      failOnSaveCount: 2,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Player), useValue: {} },
        { provide: getRepositoryToken(Match), useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(PlayersService);
    await expect(
      service.batchCreatePlayers({
        match_id: 1,
        sport: 'cricket',
        team1: {
          name: 'India',
          players: [
            { name: 'P1', role: 'Batter', score: 10 },
            { name: 'P2', role: 'Batter', score: 20 },
          ],
        },
        team2: {
          name: 'Australia',
          players: [],
        },
      }),
    ).rejects.toThrow('DB constraint failure midway');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(txMatchRepo.save).not.toHaveBeenCalled();
  });
});
