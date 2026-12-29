import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MatchesService } from './matches.service';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { Favorite } from '../database/entities/favorite.entity';
import { MatchEvent } from '../database/entities/match-event.entity';

describe('MatchesService bug fixes', () => {
  const baseMatch: Match = {
    id: 1,
    sport: MatchSport.CRICKET,
    team1: 'India',
    team2: 'Australia',
    team1_score: 100,
    team2_score: 0,
    team1_wickets: 2,
    team2_wickets: 0,
    team1_overs: 12.0,
    team2_overs: 0,
    team1_shots: 0,
    team2_shots: 0,
    team1_possession: 50,
    team2_possession: 50,
    status: MatchStatus.LIVE,
  } as Match;

  function createService(eventCount = 0) {
    const matchRepo = {
      findOne: jest.fn().mockResolvedValue({ ...baseMatch }),
      save: jest.fn().mockImplementation(async (m) => m),
    };
    const favRepo = {};
    const eventRepo = {
      count: jest.fn().mockResolvedValue(eventCount),
    };
    const gateway = { emitMatchUpdate: jest.fn() };

    return Test.createTestingModule({
      providers: [
        MatchesService,
        { provide: getRepositoryToken(Match), useValue: matchRepo },
        { provide: getRepositoryToken(Favorite), useValue: favRepo },
        { provide: getRepositoryToken(MatchEvent), useValue: eventRepo },
      ],
    })
      .compile()
      .then((mod) => ({
        service: mod.get(MatchesService),
        matchRepo,
        eventRepo,
        gateway,
      }));
  }

  it('rejects editing team1 or team2 once a match is created', async () => {
    const { service } = await createService(0);

    await expect(
      service.updateMatch(1, { team1: 'England' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateMatch(1, { team2: 'Pakistan' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows updateMatch when team1 and team2 are unchanged', async () => {
    const { service } = await createService(0);
    const res = await service.updateMatch(1, {
      team1: 'India',
      team2: 'Australia',
      venue: 'MCG',
    });
    expect(res.success).toBe(true);
    expect(res.match.venue).toBe('MCG');
  });

  it('rejects direct score updates on event-driven matches', async () => {
    const { service } = await createService(3);

    await expect(
      service.updateMatch(1, { team1_score: 250 }),
    ).rejects.toThrow(ConflictException);
  });
});
