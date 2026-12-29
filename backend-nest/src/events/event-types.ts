export type TeamSide = 'team1' | 'team2';

export type CricketExtraType = 'wd' | 'nb' | 'b' | 'lb';

export type CricketWicketKind =
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket'
  | 'obstructing_field'
  | 'timed_out'
  | 'retired_out';

export interface CricketWicketPayload {
  kind: CricketWicketKind;
  outPlayerId: number | string;
  outPlayerName?: string;
  fielderId?: number | string;
  fielderName?: string;
  newBatterId?: number | string;
  newBatterName?: string;
}

export interface CricketDeliveryPayload {
  battingSide: TeamSide;
  batterId: number | string;
  batterName?: string;
  nonStrikerId: number | string;
  nonStrikerName?: string;
  bowlerId: number | string;
  bowlerName?: string;
  runsOffBat: number;
  extraType?: CricketExtraType | null;
  extraRuns?: number;
  byeRuns?: number;
  legByeRuns?: number;
  wicket?: CricketWicketPayload | null;
}

export interface CricketInningsStartPayload {
  inningsNumber: number;
  battingSide: TeamSide;
  bowlingSide: TeamSide;
  target?: number;
  oversLimit?: number;
  strikerId?: number | string;
  strikerName?: string;
  nonStrikerId?: number | string;
  nonStrikerName?: string;
  bowlerId?: number | string;
  bowlerName?: string;
}

export interface CricketOpeningPayload {
  inningsNumber: number;
  battingSide: TeamSide;
  bowlingSide: TeamSide;
  strikerId: number | string;
  strikerName?: string;
  nonStrikerId: number | string;
  nonStrikerName?: string;
  bowlerId: number | string;
  bowlerName?: string;
  target?: number;
  oversLimit?: number;
}

export interface CricketInningsEndPayload {
  inningsNumber: number;
  reason?: 'overs_completed' | 'all_out' | 'declared' | 'target_reached' | 'abandoned' | 'other';
  autoCreated?: boolean;
}

export interface CricketOverBreakPayload {
  overNumber: number;
  nextBowlerId?: number | string;
  nextBowlerName?: string;
}

export interface CricketPenaltyRunsPayload {
  battingSide: TeamSide;
  runs: number;
  reason?: string;
}

export interface CricketRetiredHurtPayload {
  batterId: number | string;
  newBatterId?: number | string;
  newBatterName?: string;
  reason?: string;
}

export interface CricketDrsReviewPayload {
  reviewingSide: TeamSide;
  onFieldDecision: 'out' | 'not_out';
  outcome: 'upheld' | 'overturned' | 'umpires_call';
}

export interface FootballGoalPayload {
  side: TeamSide;
  minute: number;
  addedMinute?: number;
  scorerId?: number | string;
  scorerName?: string;
  assistId?: number | string;
  assistName?: string;
  goalType?: 'open_play' | 'penalty' | 'free_kick' | 'own_goal' | 'header';
}

export interface FootballCardPayload {
  side: TeamSide;
  minute: number;
  addedMinute?: number;
  playerId?: number | string;
  playerName?: string;
  cardType: 'yellow' | 'red' | 'second_yellow';
  reason?: string;
}

export interface FootballSubstitutionPayload {
  side: TeamSide;
  minute: number;
  addedMinute?: number;
  playerOutId?: number | string;
  playerOutName?: string;
  playerInId?: number | string;
  playerInName?: string;
}

export interface FootballPeriodStartPayload {
  period: number;
  label?: string;
  startMinute?: number;
}

export interface FootballPeriodEndPayload {
  period: number;
  minute: number;
}

export interface FootballAddedTimePayload {
  period: number;
  minutes: number;
}

export interface FootballVarDecisionPayload {
  side?: TeamSide;
  minute: number;
  decision: string;
  outcome: 'confirmed' | 'overturned' | 'no_action';
}

export interface FootballPenaltyShootoutKickPayload {
  side: TeamSide;
  round: number;
  playerId?: number | string;
  playerName?: string;
  scored: boolean;
}

export interface FootballStatUpdatePayload {
  team1Shots?: number;
  team2Shots?: number;
  team1Possession?: number;
  team2Possession?: number;
}

export interface BaselineSideSnapshot {
  runs?: number;
  wickets?: number;
  legalBalls?: number;
  score?: number;
  shots?: number;
  possession?: number;
}

export interface BaselineSnapshotPayload {
  sport: 'cricket' | 'football';
  team1: BaselineSideSnapshot;
  team2: BaselineSideSnapshot;
  currentPeriod?: number;
  battingSide?: TeamSide;
}

export const CRICKET_EVENT_TYPES = [
  'delivery',
  'innings_start',
  'opening',
  'innings_end',
  'over_break',
  'penalty_runs',
  'retired_hurt',
  'drs_review',
  'baseline_snapshot',
] as const;

export const FOOTBALL_EVENT_TYPES = [
  'goal',
  'card',
  'substitution',
  'period_start',
  'period_end',
  'added_time',
  'var_decision',
  'penalty_shootout_kick',
  'stat_update',
  'baseline_snapshot',
] as const;

export type CricketEventType = (typeof CRICKET_EVENT_TYPES)[number];
export type FootballEventType = (typeof FOOTBALL_EVENT_TYPES)[number];

export interface EventRecord {
  id?: string;
  match_id?: number;
  period: number;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  voided_at?: Date | string | null;
}

export function legalBallsToOversDecimal(legalBalls: number): number {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainderBalls = legalBalls % 6;
  return Number(`${completedOvers}.${remainderBalls}`);
}

export function legalBallsToOversString(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainderBalls = legalBalls % 6;
  return `${completedOvers}.${remainderBalls}`;
}

export function oversDecimalToLegalBalls(overs: number | string): number {
  const numeric = typeof overs === 'string' ? parseFloat(overs) : overs;
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  const wholeOvers = Math.floor(numeric);
  const balls = Math.round((numeric - wholeOvers) * 10);
  return wholeOvers * 6 + Math.min(Math.max(balls, 0), 5);
}
