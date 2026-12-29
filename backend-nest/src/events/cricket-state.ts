import {
  BaselineSnapshotPayload,
  CricketDeliveryPayload,
  CricketDrsReviewPayload,
  CricketInningsEndPayload,
  CricketInningsStartPayload,
  CricketOpeningPayload,
  CricketOverBreakPayload,
  CricketPenaltyRunsPayload,
  CricketRetiredHurtPayload,
  CricketWicketKind,
  EventRecord,
  TeamSide,
  legalBallsToOversDecimal,
  legalBallsToOversString,
} from './event-types';

export interface CricketBatterStats {
  playerId: string;
  name?: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  retiredHurt: boolean;
  dismissal?: string;
}

export interface CricketBowlerStats {
  playerId: string;
  name?: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface CricketFallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  playerId: string;
  playerName?: string;
  kind: CricketWicketKind;
}

export interface CricketExtras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalty: number;
  total: number;
}

export interface CricketPartnership {
  runs: number;
  balls: number;
  batter1Id?: string;
  batter2Id?: string;
}

export interface CricketInningsState {
  inningsNumber: number;
  battingSide: TeamSide;
  bowlingSide: TeamSide;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  oversDecimal: number;
  oversLimit: number | null;
  target: number | null;
  crr: number;
  rrr: number | null;
  extras: CricketExtras;
  batters: Record<string, CricketBatterStats>;
  bowlers: Record<string, CricketBowlerStats>;
  fallOfWickets: CricketFallOfWicket[];
  partnership: CricketPartnership;
  currentStrikerId: string | null;
  currentNonStrikerId: string | null;
  currentBowlerId: string | null;
  needsSetup: boolean;
  thisOver: string[];
  isCompleted: boolean;
  completionReason: string | null;
}

export interface CricketActivePlayerRef {
  playerId: string;
  name?: string;
}

export interface CricketTeamSummary {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  oversDecimal: number;
}

export interface CricketMatchState {
  sport: 'cricket';
  currentInningsNumber: number;
  needsSetup: boolean;
  currentStriker: CricketActivePlayerRef | null;
  currentNonStriker: CricketActivePlayerRef | null;
  currentBowler: CricketActivePlayerRef | null;
  team1: CricketTeamSummary;
  team2: CricketTeamSummary;
  innings: Record<number, CricketInningsState>;
  drsReviews: Array<{
    period: number;
    seq: number;
    reviewingSide: TeamSide;
    onFieldDecision: 'out' | 'not_out';
    outcome: 'upheld' | 'overturned' | 'umpires_call';
  }>;
  lastEventSeq: number;
}

export interface FoldCricketOptions {
  maxWickets?: number;
  defaultOversLimit?: number | null;
}

const BOWLER_CREDITED_WICKETS = new Set<CricketWicketKind>([
  'bowled',
  'caught',
  'lbw',
  'stumped',
  'hit_wicket',
]);

function createEmptyInnings(
  inningsNumber: number,
  battingSide: TeamSide,
  bowlingSide: TeamSide,
  oversLimit: number | null = null,
  target: number | null = null,
): CricketInningsState {
  return {
    inningsNumber,
    battingSide,
    bowlingSide,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    oversDecimal: 0,
    oversLimit,
    target,
    crr: 0,
    rrr: null,
    extras: {
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      penalty: 0,
      total: 0,
    },
    batters: {},
    bowlers: {},
    fallOfWickets: [],
    partnership: { runs: 0, balls: 0 },
    currentStrikerId: null,
    currentNonStrikerId: null,
    currentBowlerId: null,
    needsSetup: true,
    thisOver: [],
    isCompleted: false,
    completionReason: null,
  };
}

function getOrCreateBatter(
  innings: CricketInningsState,
  playerId: string,
  name?: string,
): CricketBatterStats {
  if (!innings.batters[playerId]) {
    innings.batters[playerId] = {
      playerId,
      name,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      retiredHurt: false,
    };
  } else if (name && !innings.batters[playerId].name) {
    innings.batters[playerId].name = name;
  }
  return innings.batters[playerId];
}

function getOrCreateBowler(
  innings: CricketInningsState,
  playerId: string,
  name?: string,
): CricketBowlerStats {
  if (!innings.bowlers[playerId]) {
    innings.bowlers[playerId] = {
      playerId,
      name,
      legalBalls: 0,
      overs: '0.0',
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      economy: 0,
    };
  } else if (name && !innings.bowlers[playerId].name) {
    innings.bowlers[playerId].name = name;
  }
  return innings.bowlers[playerId];
}

function formatDeliveryChip(payload: CricketDeliveryPayload): string {
  const parts: string[] = [];
  if (payload.extraType === 'wd') {
    parts.push(payload.extraRuns && payload.extraRuns > 1 ? `${payload.extraRuns}wd` : 'wd');
  } else if (payload.extraType === 'nb') {
    const bat = payload.runsOffBat || 0;
    const byes = (payload.byeRuns || 0) + (payload.legByeRuns || 0);
    if (bat > 0) parts.push(`${bat}+nb`);
    else if (byes > 0) parts.push(`${byes}b+nb`);
    else parts.push('nb');
  } else if (payload.extraType === 'b') {
    parts.push(`${payload.extraRuns || 0}b`);
  } else if (payload.extraType === 'lb') {
    parts.push(`${payload.extraRuns || 0}lb`);
  } else {
    parts.push(String(payload.runsOffBat || 0));
  }

  if (payload.wicket) {
    parts.push('W');
  }
  return parts.join('+');
}

function updateRates(innings: CricketInningsState): void {
  innings.overs = legalBallsToOversString(innings.legalBalls);
  innings.oversDecimal = legalBallsToOversDecimal(innings.legalBalls);
  innings.crr =
    innings.legalBalls > 0
      ? Number(((innings.runs / innings.legalBalls) * 6).toFixed(2))
      : 0;

  if (innings.target !== null && innings.oversLimit !== null) {
    const runsRemaining = Math.max(0, innings.target - innings.runs);
    const ballsRemaining = Math.max(0, innings.oversLimit * 6 - innings.legalBalls);
    if (runsRemaining === 0) {
      innings.rrr = 0;
    } else if (ballsRemaining > 0) {
      innings.rrr = Number(((runsRemaining / ballsRemaining) * 6).toFixed(2));
    } else {
      innings.rrr = null;
    }
  }
}

export function foldCricketEvents(
  events: EventRecord[],
  options: FoldCricketOptions = {},
): CricketMatchState {
  const maxWickets = options.maxWickets ?? 10;
  const defaultOversLimit = options.defaultOversLimit ?? null;

  const activeEvents = events
    .filter((e) => e.voided_at == null)
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const state: CricketMatchState = {
    sport: 'cricket',
    currentInningsNumber: 1,
    needsSetup: true,
    currentStriker: null,
    currentNonStriker: null,
    currentBowler: null,
    team1: { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', oversDecimal: 0 },
    team2: { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', oversDecimal: 0 },
    innings: {},
    drsReviews: [],
    lastEventSeq: 0,
  };

  // Track runs conceded in current over per innings for maiden calculation
  const overRunsTracker: Record<number, { bowlerId: string | null; runs: number; legalBalls: number }> = {};

  const ensureInnings = (
    inningsNumber: number,
    battingSide: TeamSide = inningsNumber % 2 === 1 ? 'team1' : 'team2',
  ): CricketInningsState => {
    if (!state.innings[inningsNumber]) {
      const bowlingSide: TeamSide = battingSide === 'team1' ? 'team2' : 'team1';
      state.innings[inningsNumber] = createEmptyInnings(
        inningsNumber,
        battingSide,
        bowlingSide,
        defaultOversLimit,
        null,
      );
    }
    return state.innings[inningsNumber];
  };

  for (const ev of activeEvents) {
    state.lastEventSeq = Math.max(state.lastEventSeq, ev.seq);

    if (ev.type === 'baseline_snapshot') {
      const payload = ev.payload as unknown as BaselineSnapshotPayload;
      const t1 = payload.team1 ?? {};
      const t2 = payload.team2 ?? {};

      const t1Balls = t1.legalBalls ?? 0;
      const t2Balls = t2.legalBalls ?? 0;
      state.team1 = {
        runs: t1.runs ?? t1.score ?? 0,
        wickets: t1.wickets ?? 0,
        legalBalls: t1Balls,
        overs: legalBallsToOversString(t1Balls),
        oversDecimal: legalBallsToOversDecimal(t1Balls),
      };
      state.team2 = {
        runs: t2.runs ?? t2.score ?? 0,
        wickets: t2.wickets ?? 0,
        legalBalls: t2Balls,
        overs: legalBallsToOversString(t2Balls),
        oversDecimal: legalBallsToOversDecimal(t2Balls),
      };

      const inn1 = ensureInnings(1, 'team1');
      inn1.runs = state.team1.runs;
      inn1.wickets = state.team1.wickets;
      inn1.legalBalls = state.team1.legalBalls;
      updateRates(inn1);

      if (state.team2.runs > 0 || state.team2.wickets > 0 || state.team2.legalBalls > 0) {
        const inn2 = ensureInnings(2, 'team2');
        inn2.runs = state.team2.runs;
        inn2.wickets = state.team2.wickets;
        inn2.legalBalls = state.team2.legalBalls;
        updateRates(inn2);
      }

      if (payload.currentPeriod) {
        state.currentInningsNumber = payload.currentPeriod;
      }
      continue;
    }

    if (ev.type === 'innings_start') {
      const payload = ev.payload as unknown as CricketInningsStartPayload;
      const innings = createEmptyInnings(
        payload.inningsNumber,
        payload.battingSide,
        payload.bowlingSide,
        payload.oversLimit ?? defaultOversLimit,
        payload.target ?? null,
      );
      if (payload.strikerId !== undefined) {
        const id = String(payload.strikerId);
        innings.currentStrikerId = id;
        getOrCreateBatter(innings, id, payload.strikerName);
      }
      if (payload.nonStrikerId !== undefined) {
        const id = String(payload.nonStrikerId);
        innings.currentNonStrikerId = id;
        getOrCreateBatter(innings, id, payload.nonStrikerName);
      }
      if (payload.bowlerId !== undefined) {
        const id = String(payload.bowlerId);
        innings.currentBowlerId = id;
        getOrCreateBowler(innings, id, payload.bowlerName);
      }
      innings.partnership = {
        runs: 0,
        balls: 0,
        batter1Id: innings.currentStrikerId ?? undefined,
        batter2Id: innings.currentNonStrikerId ?? undefined,
      };
      state.innings[payload.inningsNumber] = innings;
      state.currentInningsNumber = payload.inningsNumber;
      overRunsTracker[payload.inningsNumber] = { bowlerId: innings.currentBowlerId, runs: 0, legalBalls: 0 };
      continue;
    }

    if (ev.type === 'opening') {
      const payload = ev.payload as unknown as CricketOpeningPayload;
      const innings = ensureInnings(payload.inningsNumber, payload.battingSide);
      innings.battingSide = payload.battingSide;
      innings.bowlingSide = payload.bowlingSide;
      if (payload.oversLimit !== undefined) innings.oversLimit = payload.oversLimit;
      if (payload.target !== undefined) innings.target = payload.target;

      const strikerId = String(payload.strikerId);
      const nonStrikerId = String(payload.nonStrikerId);
      const bowlerId = String(payload.bowlerId);

      innings.currentStrikerId = strikerId;
      innings.currentNonStrikerId = nonStrikerId;
      innings.currentBowlerId = bowlerId;
      getOrCreateBatter(innings, strikerId, payload.strikerName);
      getOrCreateBatter(innings, nonStrikerId, payload.nonStrikerName);
      getOrCreateBowler(innings, bowlerId, payload.bowlerName);

      innings.partnership = {
        runs: 0,
        balls: 0,
        batter1Id: strikerId,
        batter2Id: nonStrikerId,
      };
      state.currentInningsNumber = payload.inningsNumber;
      if (!overRunsTracker[payload.inningsNumber]) {
        overRunsTracker[payload.inningsNumber] = { bowlerId, runs: 0, legalBalls: 0 };
      } else {
        overRunsTracker[payload.inningsNumber].bowlerId = bowlerId;
      }
      continue;
    }

    if (ev.type === 'innings_end') {
      const payload = ev.payload as unknown as CricketInningsEndPayload;
      const innings = state.innings[payload.inningsNumber];
      if (innings) {
        innings.isCompleted = true;
        innings.completionReason = payload.reason ?? 'other';
      }
      continue;
    }

    if (ev.type === 'over_break') {
      const payload = ev.payload as unknown as CricketOverBreakPayload;
      const innings = state.innings[ev.period];
      if (innings) {
        innings.thisOver = [];
        if (payload.nextBowlerId !== undefined) {
          const bowlerId = String(payload.nextBowlerId);
          innings.currentBowlerId = bowlerId;
          getOrCreateBowler(innings, bowlerId, payload.nextBowlerName);
        }
        overRunsTracker[ev.period] = { bowlerId: innings.currentBowlerId, runs: 0, legalBalls: 0 };
      }
      continue;
    }

    if (ev.type === 'penalty_runs') {
      const payload = ev.payload as unknown as CricketPenaltyRunsPayload;
      const innings = ensureInnings(ev.period, payload.battingSide);
      innings.runs += payload.runs;
      innings.extras.penalty += payload.runs;
      innings.extras.total += payload.runs;
      updateRates(innings);
      if (innings.target !== null && innings.runs >= innings.target) {
        innings.isCompleted = true;
        innings.completionReason = 'target_reached';
      }
      continue;
    }

    if (ev.type === 'retired_hurt') {
      const payload = ev.payload as unknown as CricketRetiredHurtPayload;
      const innings = state.innings[ev.period];
      if (innings) {
        const retiredId = String(payload.batterId);
        const batter = getOrCreateBatter(innings, retiredId);
        batter.retiredHurt = true;
        if (payload.newBatterId !== undefined) {
          const newId = String(payload.newBatterId);
          getOrCreateBatter(innings, newId, payload.newBatterName);
          if (innings.currentStrikerId === retiredId) {
            innings.currentStrikerId = newId;
          } else if (innings.currentNonStrikerId === retiredId) {
            innings.currentNonStrikerId = newId;
          }
          innings.partnership = {
            runs: 0,
            balls: 0,
            batter1Id: innings.currentStrikerId ?? undefined,
            batter2Id: innings.currentNonStrikerId ?? undefined,
          };
        }
      }
      continue;
    }

    if (ev.type === 'drs_review') {
      const payload = ev.payload as unknown as CricketDrsReviewPayload;
      state.drsReviews.push({
        period: ev.period,
        seq: ev.seq,
        reviewingSide: payload.reviewingSide,
        onFieldDecision: payload.onFieldDecision,
        outcome: payload.outcome,
      });
      continue;
    }

    if (ev.type === 'delivery') {
      const payload = ev.payload as unknown as CricketDeliveryPayload;
      const innings = ensureInnings(ev.period, payload.battingSide);
      state.currentInningsNumber = ev.period;

      const strikerId = String(payload.batterId);
      const nonStrikerId = String(payload.nonStrikerId);
      const bowlerId = String(payload.bowlerId);

      innings.currentStrikerId = strikerId;
      innings.currentNonStrikerId = nonStrikerId;
      innings.currentBowlerId = bowlerId;

      const batter = getOrCreateBatter(innings, strikerId, payload.batterName);
      getOrCreateBatter(innings, nonStrikerId, payload.nonStrikerName);
      const bowler = getOrCreateBowler(innings, bowlerId, payload.bowlerName);

      if (!overRunsTracker[ev.period]) {
        overRunsTracker[ev.period] = { bowlerId, runs: 0, legalBalls: 0 };
      }
      const tracker = overRunsTracker[ev.period];
      if (tracker.bowlerId !== bowlerId) {
        tracker.bowlerId = bowlerId;
      }

      const extraType = payload.extraType ?? null;
      const extraRuns = payload.extraRuns ?? 0;
      const byeRuns = payload.byeRuns ?? 0;
      const legByeRuns = payload.legByeRuns ?? 0;
      const runsOffBat = payload.runsOffBat ?? 0;

      const isWide = extraType === 'wd';
      const isNoBall = extraType === 'nb';
      const isLegalBall = !isWide && !isNoBall;

      // Team runs
      const totalDeliveryRuns = runsOffBat + extraRuns + byeRuns + legByeRuns;
      innings.runs += totalDeliveryRuns;

      // Extras & bowler runs conceded
      let bowlerRuns = runsOffBat;
      if (isWide) {
        innings.extras.wides += extraRuns;
        innings.extras.total += extraRuns;
        bowler.wides += extraRuns;
        bowlerRuns += extraRuns;
      } else if (isNoBall) {
        innings.extras.noBalls += extraRuns;
        innings.extras.total += extraRuns;
        bowler.noBalls += 1;
        bowlerRuns += extraRuns; // Only nb penalty + runsOffBat charged to bowler, NOT byes/legByes off nb
        if (byeRuns > 0) {
          innings.extras.byes += byeRuns;
          innings.extras.total += byeRuns;
        }
        if (legByeRuns > 0) {
          innings.extras.legByes += legByeRuns;
          innings.extras.total += legByeRuns;
        }
      } else if (extraType === 'b') {
        innings.extras.byes += extraRuns;
        innings.extras.total += extraRuns;
      } else if (extraType === 'lb') {
        innings.extras.legByes += extraRuns;
        innings.extras.total += extraRuns;
      }

      bowler.runsConceded += bowlerRuns;
      tracker.runs += bowlerRuns;

      // Batter stats (wides do not count as balls faced; no-balls do)
      if (!isWide) {
        batter.ballsFaced += 1;
        batter.runs += runsOffBat;
        if (runsOffBat === 4) batter.fours += 1;
        if (runsOffBat === 6) batter.sixes += 1;
        batter.strikeRate =
          batter.ballsFaced > 0
            ? Number(((batter.runs / batter.ballsFaced) * 100).toFixed(2))
            : 0;
      }

      // Partnership
      innings.partnership.runs += totalDeliveryRuns;
      if (!isWide) {
        innings.partnership.balls += 1;
      }

      // Legal ball & over tracking
      if (isLegalBall) {
        innings.legalBalls += 1;
        bowler.legalBalls += 1;
        tracker.legalBalls += 1;
      }

      bowler.overs = legalBallsToOversString(bowler.legalBalls);
      bowler.economy =
        bowler.legalBalls > 0
          ? Number(((bowler.runsConceded / bowler.legalBalls) * 6).toFixed(2))
          : 0;

      // This over chips
      if (innings.legalBalls % 6 === 1 && isLegalBall && innings.thisOver.length >= 6) {
        innings.thisOver = [];
      }
      innings.thisOver.push(formatDeliveryChip(payload));

      // Check maiden at end of over
      const overJustCompleted = isLegalBall && innings.legalBalls % 6 === 0;
      if (overJustCompleted && tracker.legalBalls === 6) {
        if (tracker.runs === 0) {
          bowler.maidens += 1;
        }
        overRunsTracker[ev.period] = { bowlerId: null, runs: 0, legalBalls: 0 };
      }

      updateRates(innings);

      // Strike rotation from runs scored on this delivery
      const runsCrossed = isWide
        ? Math.max(0, extraRuns - 1)
        : runsOffBat + (extraType === 'b' || extraType === 'lb' ? extraRuns : 0) + byeRuns + legByeRuns;

      if (runsCrossed % 2 === 1) {
        const tmp = innings.currentStrikerId;
        innings.currentStrikerId = innings.currentNonStrikerId;
        innings.currentNonStrikerId = tmp;
      }

      // Wicket handling
      if (payload.wicket) {
        const wicket = payload.wicket;
        const outId = String(wicket.outPlayerId);
        const outBatter = getOrCreateBatter(innings, outId, wicket.outPlayerName);
        outBatter.isOut = true;
        outBatter.dismissal = wicket.kind;

        innings.wickets += 1;
        if (BOWLER_CREDITED_WICKETS.has(wicket.kind)) {
          bowler.wickets += 1;
        }

        innings.fallOfWickets.push({
          wicketNumber: innings.wickets,
          score: innings.runs,
          overs: innings.overs,
          playerId: outId,
          playerName: wicket.outPlayerName ?? outBatter.name,
          kind: wicket.kind,
        });

        if (wicket.newBatterId !== undefined) {
          const newId = String(wicket.newBatterId);
          getOrCreateBatter(innings, newId, wicket.newBatterName);
          if (innings.currentStrikerId === outId) {
            innings.currentStrikerId = newId;
          } else if (innings.currentNonStrikerId === outId) {
            innings.currentNonStrikerId = newId;
          }
        } else {
          if (innings.currentStrikerId === outId) {
            innings.currentStrikerId = null;
          } else if (innings.currentNonStrikerId === outId) {
            innings.currentNonStrikerId = null;
          }
        }

        innings.partnership = {
          runs: 0,
          balls: 0,
          batter1Id: innings.currentStrikerId ?? undefined,
          batter2Id: innings.currentNonStrikerId ?? undefined,
        };
      }

      // End-of-over strike rotation
      if (overJustCompleted) {
        const tmp = innings.currentStrikerId;
        innings.currentStrikerId = innings.currentNonStrikerId;
        innings.currentNonStrikerId = tmp;
      }

      // Check innings completion conditions
      if (innings.wickets >= maxWickets) {
        innings.isCompleted = true;
        innings.completionReason = 'all_out';
      } else if (innings.target !== null && innings.runs >= innings.target) {
        innings.isCompleted = true;
        innings.completionReason = 'target_reached';
      } else if (
        innings.oversLimit !== null &&
        innings.legalBalls >= innings.oversLimit * 6
      ) {
        innings.isCompleted = true;
        innings.completionReason = 'overs_completed';
      }
    }
  }

  // Sync top-level team1 / team2 summaries and active striker/non-striker/bowler
  for (const inn of Object.values(state.innings)) {
    inn.needsSetup =
      inn.currentStrikerId === null ||
      inn.currentNonStrikerId === null ||
      inn.currentBowlerId === null;

    const summary: CricketTeamSummary = {
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: inn.overs,
      oversDecimal: inn.oversDecimal,
    };
    if (inn.battingSide === 'team1') {
      state.team1 = summary;
    } else {
      state.team2 = summary;
    }
  }

  const activeInnings = state.innings[state.currentInningsNumber];
  if (activeInnings) {
    state.needsSetup = activeInnings.needsSetup;
    state.currentStriker = activeInnings.currentStrikerId
      ? {
          playerId: activeInnings.currentStrikerId,
          name: activeInnings.batters[activeInnings.currentStrikerId]?.name,
        }
      : null;
    state.currentNonStriker = activeInnings.currentNonStrikerId
      ? {
          playerId: activeInnings.currentNonStrikerId,
          name: activeInnings.batters[activeInnings.currentNonStrikerId]?.name,
        }
      : null;
    state.currentBowler = activeInnings.currentBowlerId
      ? {
          playerId: activeInnings.currentBowlerId,
          name: activeInnings.bowlers[activeInnings.currentBowlerId]?.name,
        }
      : null;
  }

  return state;
}
