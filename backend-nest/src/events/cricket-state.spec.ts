import { foldCricketEvents } from './cricket-state';
import {
  EventRecord,
  oversDecimalToLegalBalls,
  legalBallsToOversString,
} from './event-types';

describe('foldCricketEvents', () => {
  const baseInningsStart: EventRecord = {
    period: 1,
    seq: 1,
    type: 'innings_start',
    payload: {
      inningsNumber: 1,
      battingSide: 'team1',
      bowlingSide: 'team2',
      oversLimit: 20,
      strikerId: 'p1',
      strikerName: 'Rohit',
      nonStrikerId: 'p2',
      nonStrikerName: 'Virat',
      bowlerId: 'b1',
      bowlerName: 'Starc',
    },
  };

  it('converts legacy overs decimal to legal balls accurately', () => {
    expect(oversDecimalToLegalBalls(12.3)).toBe(75);
    expect(oversDecimalToLegalBalls('12.3')).toBe(75);
    expect(oversDecimalToLegalBalls(0)).toBe(0);
    expect(legalBallsToOversString(75)).toBe('12.3');
  });

  it('handles no-ball with runs (4 off bat + 1 nb = 5 runs, 0 legal balls)', () => {
    const events: EventRecord[] = [
      baseInningsStart,
      {
        period: 1,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 4,
          extraType: 'nb',
          extraRuns: 1,
        },
      },
      {
        period: 1,
        seq: 3,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 1,
          extraType: 'nb',
          extraRuns: 1,
        },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.runs).toBe(7); // 5 + 2
    expect(inn.legalBalls).toBe(0);
    expect(inn.overs).toBe('0.0');
    expect(inn.extras.noBalls).toBe(2);
    expect(inn.batters['p1'].runs).toBe(5);
    expect(inn.batters['p1'].ballsFaced).toBe(2);
    expect(inn.batters['p1'].fours).toBe(1);
    expect(inn.bowlers['b1'].runsConceded).toBe(7);
    expect(inn.bowlers['b1'].noBalls).toBe(2);
    expect(inn.bowlers['b1'].legalBalls).toBe(0);
    // 1 run on seq 3 rotated strike
    expect(inn.currentStrikerId).toBe('p2');
    expect(inn.currentNonStrikerId).toBe('p1');
  });

  it('handles wide with overthrow (5 wides, 0 legal balls, strike preserved)', () => {
    const events: EventRecord[] = [
      baseInningsStart,
      {
        period: 1,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 0,
          extraType: 'wd',
          extraRuns: 5, // 1 wide + 4 overthrow
        },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.runs).toBe(5);
    expect(inn.legalBalls).toBe(0);
    expect(inn.extras.wides).toBe(5);
    expect(inn.batters['p1'].ballsFaced).toBe(0);
    expect(inn.bowlers['b1'].runsConceded).toBe(5);
    expect(inn.bowlers['b1'].wides).toBe(5);
    expect(inn.currentStrikerId).toBe('p1');
  });

  it('handles run-out on a run (run counts, bowler not credited, new batter replaces out player)', () => {
    const events: EventRecord[] = [
      baseInningsStart,
      {
        period: 1,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 1,
          wicket: {
            kind: 'run_out',
            outPlayerId: 'p2',
            outPlayerName: 'Virat',
            fielderId: 'f1',
            newBatterId: 'p3',
            newBatterName: 'Surya',
          },
        },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.runs).toBe(1);
    expect(inn.wickets).toBe(1);
    expect(inn.legalBalls).toBe(1);
    expect(inn.batters['p1'].runs).toBe(1);
    expect(inn.batters['p2'].isOut).toBe(true);
    expect(inn.batters['p2'].dismissal).toBe('run_out');
    expect(inn.bowlers['b1'].wickets).toBe(0); // run_out not credited to bowler
    expect(inn.fallOfWickets).toHaveLength(1);
    expect(inn.partnership.runs).toBe(0);
    // 1 run rotated p1->nonStriker, p2->striker, then p2 replaced by p3
    expect(inn.currentStrikerId).toBe('p3');
    expect(inn.currentNonStrikerId).toBe('p1');
  });

  it('handles wicket on last ball of over (over completes, end-of-over strike rotation)', () => {
    const events: EventRecord[] = [baseInningsStart];
    for (let i = 1; i <= 5; i += 1) {
      events.push({
        period: 1,
        seq: i + 1,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 0,
        },
      });
    }
    // 6th ball: bowled!
    events.push({
      period: 1,
      seq: 7,
      type: 'delivery',
      payload: {
        battingSide: 'team1',
        batterId: 'p1',
        nonStrikerId: 'p2',
        bowlerId: 'b1',
        runsOffBat: 0,
        wicket: {
          kind: 'bowled',
          outPlayerId: 'p1',
          newBatterId: 'p3',
          newBatterName: 'Surya',
        },
      },
    });

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.legalBalls).toBe(6);
    expect(inn.overs).toBe('1.0');
    expect(inn.wickets).toBe(1);
    expect(inn.bowlers['b1'].wickets).toBe(1);
    expect(inn.bowlers['b1'].maidens).toBe(1);
    // p3 replaced p1 at striker end, then end-of-over rotated p2 to striker and p3 to non-striker
    expect(inn.currentStrikerId).toBe('p2');
    expect(inn.currentNonStrikerId).toBe('p3');
  });

  it('handles byes off a no-ball (byes not charged to batter or bowler, 0 legal balls)', () => {
    const events: EventRecord[] = [
      baseInningsStart,
      {
        period: 1,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 0,
          extraType: 'nb',
          extraRuns: 1,
          byeRuns: 2,
        },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.runs).toBe(3); // 1 nb + 2 byes
    expect(inn.legalBalls).toBe(0);
    expect(inn.extras.noBalls).toBe(1);
    expect(inn.extras.byes).toBe(2);
    expect(inn.extras.total).toBe(3);
    expect(inn.batters['p1'].runs).toBe(0);
    expect(inn.bowlers['b1'].runsConceded).toBe(1); // Only the 1 nb penalty
    expect(inn.currentStrikerId).toBe('p1'); // 2 byes is even
  });

  it('marks innings completed on all out (10 wickets)', () => {
    const events: EventRecord[] = [baseInningsStart];
    for (let i = 1; i <= 10; i += 1) {
      events.push({
        period: 1,
        seq: i + 1,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: `p${i}`,
          nonStrikerId: 'p11',
          bowlerId: 'b1',
          runsOffBat: 0,
          wicket: {
            kind: 'caught',
            outPlayerId: `p${i}`,
            newBatterId: i < 10 ? `p${i + 2}` : undefined,
          },
        },
      });
    }

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.wickets).toBe(10);
    expect(inn.isCompleted).toBe(true);
    expect(inn.completionReason).toBe('all_out');
  });

  it('marks innings completed when chase target is reached', () => {
    const events: EventRecord[] = [
      {
        period: 2,
        seq: 1,
        type: 'innings_start',
        payload: {
          inningsNumber: 2,
          battingSide: 'team2',
          bowlingSide: 'team1',
          target: 10,
          oversLimit: 20,
          strikerId: 't2p1',
          nonStrikerId: 't2p2',
          bowlerId: 't1b1',
        },
      },
      {
        period: 2,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team2',
          batterId: 't2p1',
          nonStrikerId: 't2p2',
          bowlerId: 't1b1',
          runsOffBat: 6,
        },
      },
      {
        period: 2,
        seq: 3,
        type: 'delivery',
        payload: {
          battingSide: 'team2',
          batterId: 't2p1',
          nonStrikerId: 't2p2',
          bowlerId: 't1b1',
          runsOffBat: 4,
        },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[2];
    expect(inn.runs).toBe(10);
    expect(inn.isCompleted).toBe(true);
    expect(inn.completionReason).toBe('target_reached');
    expect(inn.rrr).toBe(0);
    expect(state.team2.runs).toBe(10);
  });

  it('ignores voided events and supports baseline_snapshot starting state', () => {
    const events: EventRecord[] = [
      {
        period: 1,
        seq: 1,
        type: 'baseline_snapshot',
        payload: {
          sport: 'cricket',
          team1: { runs: 120, wickets: 3, legalBalls: 75 },
          team2: { runs: 0, wickets: 0, legalBalls: 0 },
          currentPeriod: 1,
        },
      },
      {
        period: 1,
        seq: 2,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p4',
          nonStrikerId: 'p5',
          bowlerId: 'b2',
          runsOffBat: 6,
        },
        voided_at: new Date(),
      },
    ];

    const state = foldCricketEvents(events);
    expect(state.team1.runs).toBe(120);
    expect(state.team1.wickets).toBe(3);
    expect(state.team1.legalBalls).toBe(75);
    expect(state.team1.overs).toBe('12.3');
    expect(state.needsSetup).toBe(true);
    expect(state.currentStriker).toBeNull();
    expect(state.currentNonStriker).toBeNull();
    expect(state.currentBowler).toBeNull();
  });

  it('exposes top-level currentStriker, currentNonStriker, currentBowler and clears needsSetup', () => {
    const events: EventRecord[] = [baseInningsStart];
    const state = foldCricketEvents(events);
    expect(state.needsSetup).toBe(false);
    expect(state.currentStriker).toEqual({ playerId: 'p1', name: 'Rohit' });
    expect(state.currentNonStriker).toEqual({ playerId: 'p2', name: 'Virat' });
    expect(state.currentBowler).toEqual({ playerId: 'b1', name: 'Starc' });
  });

  it('handles penalty_runs and retired_hurt', () => {
    const events: EventRecord[] = [
      baseInningsStart,
      {
        period: 1,
        seq: 2,
        type: 'penalty_runs',
        payload: { battingSide: 'team1', runs: 5, reason: 'Ball hit helmet' },
      },
      {
        period: 1,
        seq: 3,
        type: 'retired_hurt',
        payload: { batterId: 'p1', newBatterId: 'p3', newBatterName: 'Surya' },
      },
    ];

    const state = foldCricketEvents(events);
    const inn = state.innings[1];
    expect(inn.runs).toBe(5);
    expect(inn.extras.penalty).toBe(5);
    expect(inn.extras.total).toBe(5);
    expect(inn.batters['p1'].retiredHurt).toBe(true);
    expect(inn.batters['p1'].isOut).toBe(false);
    expect(state.currentStriker).toEqual({ playerId: 'p3', name: 'Surya' });
  });

  it('marks innings completed when overs_limit is reached', () => {
    const events: EventRecord[] = [
      {
        ...baseInningsStart,
        payload: { ...baseInningsStart.payload, oversLimit: 1 },
      },
    ];
    for (let i = 1; i <= 6; i += 1) {
      events.push({
        period: 1,
        seq: i + 1,
        type: 'delivery',
        payload: {
          battingSide: 'team1',
          batterId: 'p1',
          nonStrikerId: 'p2',
          bowlerId: 'b1',
          runsOffBat: 1,
        },
      });
    }

    const state = foldCricketEvents(events);
    expect(state.innings[1].isCompleted).toBe(true);
    expect(state.innings[1].completionReason).toBe('overs_completed');
    expect(state.innings[1].overs).toBe('1.0');
  });
});
