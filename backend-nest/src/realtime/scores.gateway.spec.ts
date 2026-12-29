import { ScoresGateway } from './scores.gateway';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { Socket, Server } from 'socket.io';

describe('ScoresGateway', () => {
  it('joins and leaves live and match rooms', async () => {
    const gateway = new ScoresGateway();
    const join = jest.fn().mockResolvedValue(undefined);
    const leave = jest.fn().mockResolvedValue(undefined);
    const client = { id: 'c1', join, leave } as unknown as Socket;

    await expect(gateway.handleSubscribeLive(client)).resolves.toEqual({ room: 'live' });
    expect(join).toHaveBeenCalledWith('live');

    await expect(gateway.handleSubscribeMatch(client, { matchId: 42 })).resolves.toEqual({
      room: 'match:42',
    });
    expect(join).toHaveBeenCalledWith('match:42');

    await expect(gateway.handleSubscribeMatch(client, { matchId: -1 })).resolves.toEqual({
      room: null,
    });

    await expect(gateway.handleUnsubscribeLive(client)).resolves.toEqual({ room: 'live' });
    expect(leave).toHaveBeenCalledWith('live');

    await expect(gateway.handleUnsubscribeMatch(client, 42)).resolves.toEqual({
      room: 'match:42',
    });
    expect(leave).toHaveBeenCalledWith('match:42');
  });

  it('emits score:update to both live and match rooms', () => {
    const gateway = new ScoresGateway();
    const emit = jest.fn();
    const to2 = jest.fn().mockReturnValue({ emit });
    const to1 = jest.fn().mockReturnValue({ to: to2 });
    gateway.server = { to: to1 } as unknown as Server;

    const match = {
      id: 7,
      sport: MatchSport.CRICKET,
      team1: 'India',
      team2: 'Australia',
      team1_score: 120,
      team2_score: 0,
      team1_wickets: 2,
      team2_wickets: 0,
      team1_overs: 14.2,
      team2_overs: 0,
      team1_shots: 0,
      team2_shots: 0,
      team1_possession: 50,
      team2_possession: 50,
      status: MatchStatus.LIVE,
    } as Match;

    gateway.emitMatchUpdate(match);

    expect(to1).toHaveBeenCalledWith('live');
    expect(to2).toHaveBeenCalledWith('match:7');
    expect(emit).toHaveBeenCalledWith(
      'score:update',
      expect.objectContaining({
        matchId: 7,
        match: expect.objectContaining({
          id: 7,
          team1_score: 120,
          team1_wickets: 2,
        }),
      }),
    );
  });
});
