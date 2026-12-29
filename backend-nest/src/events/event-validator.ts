import { BadRequestException } from '@nestjs/common';
import {
  CRICKET_EVENT_TYPES,
  FOOTBALL_EVENT_TYPES,
} from './event-types';

const TEAM_SIDES = new Set(['team1', 'team2']);
const EXTRA_TYPES = new Set(['wd', 'nb', 'b', 'lb']);
const WICKET_KINDS = new Set([
  'bowled',
  'caught',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket',
  'obstructing_field',
  'timed_out',
  'retired_out',
]);
const GOAL_TYPES = new Set(['open_play', 'penalty', 'free_kick', 'own_goal', 'header']);
const CARD_TYPES = new Set(['yellow', 'red', 'second_yellow']);
const DRS_DECISIONS = new Set(['out', 'not_out']);
const DRS_OUTCOMES = new Set(['upheld', 'overturned', 'umpires_call']);
const VAR_OUTCOMES = new Set(['confirmed', 'overturned', 'no_action']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isPlayerId(value: unknown): boolean {
  return (
    (typeof value === 'number' && Number.isInteger(value) && value > 0) ||
    (typeof value === 'string' && value.trim().length > 0)
  );
}

function fail(message: string): never {
  throw new BadRequestException(message);
}

export function validateEventPayload(
  sport: 'cricket' | 'football',
  type: string,
  payload: unknown,
): Record<string, unknown> {
  if (!isObject(payload)) {
    fail('Event payload must be a JSON object');
  }

  const allowedTypes: readonly string[] =
    sport === 'cricket' ? CRICKET_EVENT_TYPES : FOOTBALL_EVENT_TYPES;
  if (!allowedTypes.includes(type)) {
    fail(`Unknown event type "${type}" for sport "${sport}"`);
  }

  if (type === 'baseline_snapshot') {
    if (payload.sport !== sport) {
      fail(`baseline_snapshot.sport must be "${sport}"`);
    }
    if (!isObject(payload.team1) || !isObject(payload.team2)) {
      fail('baseline_snapshot must include team1 and team2 objects');
    }
    return payload;
  }

  if (sport === 'cricket') {
    return validateCricketPayload(type, payload);
  }
  return validateFootballPayload(type, payload);
}

function validateCricketPayload(
  type: string,
  p: Record<string, unknown>,
): Record<string, unknown> {
  switch (type) {
    case 'delivery': {
      if (!TEAM_SIDES.has(String(p.battingSide))) {
        fail('delivery.battingSide must be "team1" or "team2"');
      }
      if (!isPlayerId(p.batterId)) fail('delivery.batterId is required');
      if (!isPlayerId(p.nonStrikerId)) fail('delivery.nonStrikerId is required');
      if (!isPlayerId(p.bowlerId)) fail('delivery.bowlerId is required');
      if (!isNonNegativeInt(p.runsOffBat) || p.runsOffBat > 6) {
        fail('delivery.runsOffBat must be an integer between 0 and 6');
      }
      if (p.extraType !== undefined && p.extraType !== null && !EXTRA_TYPES.has(String(p.extraType))) {
        fail('delivery.extraType must be one of wd, nb, b, lb');
      }
      if (p.extraRuns !== undefined && !isNonNegativeInt(p.extraRuns)) {
        fail('delivery.extraRuns must be a non-negative integer');
      }
      if (p.byeRuns !== undefined && !isNonNegativeInt(p.byeRuns)) {
        fail('delivery.byeRuns must be a non-negative integer');
      }
      if (p.legByeRuns !== undefined && !isNonNegativeInt(p.legByeRuns)) {
        fail('delivery.legByeRuns must be a non-negative integer');
      }
      if (p.wicket !== undefined && p.wicket !== null) {
        if (!isObject(p.wicket)) fail('delivery.wicket must be an object');
        if (!WICKET_KINDS.has(String(p.wicket.kind))) {
          fail('delivery.wicket.kind is invalid');
        }
        if (!isPlayerId(p.wicket.outPlayerId)) {
          fail('delivery.wicket.outPlayerId is required');
        }
      }
      return p;
    }
    case 'innings_start': {
      if (!isPositiveInt(p.inningsNumber)) fail('innings_start.inningsNumber must be a positive integer');
      if (!TEAM_SIDES.has(String(p.battingSide))) fail('innings_start.battingSide must be team1 or team2');
      if (!TEAM_SIDES.has(String(p.bowlingSide))) fail('innings_start.bowlingSide must be team1 or team2');
      if (p.battingSide === p.bowlingSide) fail('innings_start.battingSide and bowlingSide must differ');
      if (p.target !== undefined && !isPositiveInt(p.target)) fail('innings_start.target must be a positive integer');
      if (p.oversLimit !== undefined && !isPositiveInt(p.oversLimit)) {
        fail('innings_start.oversLimit must be a positive integer');
      }
      return p;
    }
    case 'opening': {
      if (!isPositiveInt(p.inningsNumber)) fail('opening.inningsNumber must be a positive integer');
      if (!TEAM_SIDES.has(String(p.battingSide))) fail('opening.battingSide must be team1 or team2');
      if (!TEAM_SIDES.has(String(p.bowlingSide))) fail('opening.bowlingSide must be team1 or team2');
      if (p.battingSide === p.bowlingSide) fail('opening.battingSide and bowlingSide must differ');
      if (!isPlayerId(p.strikerId)) fail('opening.strikerId is required');
      if (!isPlayerId(p.nonStrikerId)) fail('opening.nonStrikerId is required');
      if (!isPlayerId(p.bowlerId)) fail('opening.bowlerId is required');
      return p;
    }
    case 'innings_end': {
      if (!isPositiveInt(p.inningsNumber)) fail('innings_end.inningsNumber must be a positive integer');
      return p;
    }
    case 'over_break': {
      if (!isPositiveInt(p.overNumber)) fail('over_break.overNumber must be a positive integer');
      return p;
    }
    case 'penalty_runs': {
      if (!TEAM_SIDES.has(String(p.battingSide))) fail('penalty_runs.battingSide must be team1 or team2');
      if (!isPositiveInt(p.runs)) fail('penalty_runs.runs must be a positive integer');
      return p;
    }
    case 'retired_hurt': {
      if (!isPlayerId(p.batterId)) fail('retired_hurt.batterId is required');
      return p;
    }
    case 'drs_review': {
      if (!TEAM_SIDES.has(String(p.reviewingSide))) fail('drs_review.reviewingSide must be team1 or team2');
      if (!DRS_DECISIONS.has(String(p.onFieldDecision))) fail('drs_review.onFieldDecision must be out or not_out');
      if (!DRS_OUTCOMES.has(String(p.outcome))) fail('drs_review.outcome is invalid');
      return p;
    }
    default:
      fail(`Unsupported cricket event type: ${type}`);
  }
}

function validateFootballPayload(
  type: string,
  p: Record<string, unknown>,
): Record<string, unknown> {
  switch (type) {
    case 'goal': {
      if (!TEAM_SIDES.has(String(p.side))) fail('goal.side must be team1 or team2');
      if (!isNonNegativeInt(p.minute)) fail('goal.minute must be a non-negative integer');
      if (p.addedMinute !== undefined && !isNonNegativeInt(p.addedMinute)) {
        fail('goal.addedMinute must be a non-negative integer');
      }
      if (p.goalType !== undefined && !GOAL_TYPES.has(String(p.goalType))) {
        fail('goal.goalType is invalid');
      }
      return p;
    }
    case 'card': {
      if (!TEAM_SIDES.has(String(p.side))) fail('card.side must be team1 or team2');
      if (!isNonNegativeInt(p.minute)) fail('card.minute must be a non-negative integer');
      if (!CARD_TYPES.has(String(p.cardType))) fail('card.cardType must be yellow, red, or second_yellow');
      return p;
    }
    case 'substitution': {
      if (!TEAM_SIDES.has(String(p.side))) fail('substitution.side must be team1 or team2');
      if (!isNonNegativeInt(p.minute)) fail('substitution.minute must be a non-negative integer');
      return p;
    }
    case 'period_start': {
      if (!isPositiveInt(p.period)) fail('period_start.period must be a positive integer');
      if (p.startMinute !== undefined && !isNonNegativeInt(p.startMinute)) {
        fail('period_start.startMinute must be a non-negative integer');
      }
      return p;
    }
    case 'period_end': {
      if (!isPositiveInt(p.period)) fail('period_end.period must be a positive integer');
      if (!isNonNegativeInt(p.minute)) fail('period_end.minute must be a non-negative integer');
      return p;
    }
    case 'added_time': {
      if (!isPositiveInt(p.period)) fail('added_time.period must be a positive integer');
      if (!isNonNegativeInt(p.minutes)) fail('added_time.minutes must be a non-negative integer');
      return p;
    }
    case 'var_decision': {
      if (p.side !== undefined && !TEAM_SIDES.has(String(p.side))) {
        fail('var_decision.side must be team1 or team2');
      }
      if (!isNonNegativeInt(p.minute)) fail('var_decision.minute must be a non-negative integer');
      if (typeof p.decision !== 'string' || p.decision.trim().length === 0) {
        fail('var_decision.decision is required');
      }
      if (!VAR_OUTCOMES.has(String(p.outcome))) fail('var_decision.outcome is invalid');
      return p;
    }
    case 'penalty_shootout_kick': {
      if (!TEAM_SIDES.has(String(p.side))) fail('penalty_shootout_kick.side must be team1 or team2');
      if (!isPositiveInt(p.round)) fail('penalty_shootout_kick.round must be a positive integer');
      if (typeof p.scored !== 'boolean') fail('penalty_shootout_kick.scored must be a boolean');
      return p;
    }
    case 'stat_update': {
      const hasAny =
        p.team1Shots !== undefined ||
        p.team2Shots !== undefined ||
        p.team1Possession !== undefined ||
        p.team2Possession !== undefined;
      if (!hasAny) {
        fail('stat_update must provide at least one stat field');
      }
      if (p.team1Shots !== undefined && !isNonNegativeInt(p.team1Shots)) {
        fail('stat_update.team1Shots must be a non-negative integer');
      }
      if (p.team2Shots !== undefined && !isNonNegativeInt(p.team2Shots)) {
        fail('stat_update.team2Shots must be a non-negative integer');
      }
      if (
        p.team1Possession !== undefined &&
        (!isNonNegativeInt(p.team1Possession) || p.team1Possession > 100)
      ) {
        fail('stat_update.team1Possession must be an integer between 0 and 100');
      }
      if (
        p.team2Possession !== undefined &&
        (!isNonNegativeInt(p.team2Possession) || p.team2Possession > 100)
      ) {
        fail('stat_update.team2Possession must be an integer between 0 and 100');
      }
      return p;
    }
    default:
      fail(`Unsupported football event type: ${type}`);
  }
}
