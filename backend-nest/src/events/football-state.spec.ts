import { foldFootballEvents } from './football-state';
import { EventRecord } from './event-types';

describe('foldFootballEvents', () => {
  it('folds baseline_snapshot, stat_update, goals, cards, and shootout', () => {
    const events: EventRecord[] = [
      {
        period: 1,
        seq: 1,
        type: 'baseline_snapshot',
        payload: {
          sport: 'football',
          team1: { score: 1, shots: 5, possession: 55 },
          team2: { score: 0, shots: 3, possession: 45 },
          currentPeriod: 1,
        },
      },
      {
        period: 1,
        seq: 2,
        type: 'goal',
        payload: {
          side: 'team2',
          minute: 38,
          scorerName: 'Mbappe',
          goalType: 'open_play',
        },
      },
      {
        period: 1,
        seq: 3,
        type: 'card',
        payload: {
          side: 'team1',
          minute: 42,
          playerName: 'Casemiro',
          cardType: 'second_yellow',
        },
      },
      {
        period: 2,
        seq: 4,
        type: 'stat_update',
        payload: {
          team1Shots: 11,
          team2Shots: 9,
          team1Possession: 52,
          team2Possession: 48,
        },
      },
      {
        period: 2,
        seq: 5,
        type: 'goal',
        payload: {
          side: 'team1',
          minute: 88,
          scorerName: 'Rashford',
        },
        voided_at: new Date(),
      },
      {
        period: 5,
        seq: 6,
        type: 'penalty_shootout_kick',
        payload: {
          side: 'team1',
          round: 1,
          playerName: 'Bruno',
          scored: true,
        },
      },
    ];

    const state = foldFootballEvents(events);
    expect(state.team1.score).toBe(1); // seq 5 was voided
    expect(state.team2.score).toBe(1);
    expect(state.team1.shots).toBe(11);
    expect(state.team2.shots).toBe(9);
    expect(state.team1.possession).toBe(52);
    expect(state.team2.possession).toBe(48);
    expect(state.team1.yellowCards).toBe(1);
    expect(state.team1.redCards).toBe(1);
    expect(state.team1.shootoutScore).toBe(1);
    expect(state.minute).toBe(42);
    expect(state.timeline).toHaveLength(3); // goal, card, shootout
  });
});
