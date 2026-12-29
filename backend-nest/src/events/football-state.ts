import {
  BaselineSnapshotPayload,
  EventRecord,
  FootballAddedTimePayload,
  FootballCardPayload,
  FootballGoalPayload,
  FootballPenaltyShootoutKickPayload,
  FootballPeriodEndPayload,
  FootballPeriodStartPayload,
  FootballStatUpdatePayload,
  FootballSubstitutionPayload,
  FootballVarDecisionPayload,
  TeamSide,
} from './event-types';

export interface FootballTeamSummary {
  score: number;
  shots: number;
  possession: number;
  yellowCards: number;
  redCards: number;
  shootoutScore: number;
}

export interface FootballTimelineItem {
  seq: number;
  period: number;
  type: string;
  minute: number;
  addedMinute?: number;
  side?: TeamSide;
  summary: string;
  payload: Record<string, unknown>;
}

export interface FootballMatchState {
  sport: 'football';
  currentPeriod: number;
  minute: number;
  addedTimeByPeriod: Record<number, number>;
  team1: FootballTeamSummary;
  team2: FootballTeamSummary;
  cards: Array<FootballCardPayload & { seq: number; period: number }>;
  shootout: {
    team1: Array<FootballPenaltyShootoutKickPayload & { seq: number }>;
    team2: Array<FootballPenaltyShootoutKickPayload & { seq: number }>;
  };
  timeline: FootballTimelineItem[];
  lastEventSeq: number;
}

export function foldFootballEvents(events: EventRecord[]): FootballMatchState {
  const activeEvents = events
    .filter((e) => e.voided_at == null)
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const state: FootballMatchState = {
    sport: 'football',
    currentPeriod: 1,
    minute: 0,
    addedTimeByPeriod: {},
    team1: {
      score: 0,
      shots: 0,
      possession: 50,
      yellowCards: 0,
      redCards: 0,
      shootoutScore: 0,
    },
    team2: {
      score: 0,
      shots: 0,
      possession: 50,
      yellowCards: 0,
      redCards: 0,
      shootoutScore: 0,
    },
    cards: [],
    shootout: {
      team1: [],
      team2: [],
    },
    timeline: [],
    lastEventSeq: 0,
  };

  for (const ev of activeEvents) {
    state.lastEventSeq = Math.max(state.lastEventSeq, ev.seq);

    if (ev.type === 'baseline_snapshot') {
      const payload = ev.payload as unknown as BaselineSnapshotPayload;
      const t1 = payload.team1 ?? {};
      const t2 = payload.team2 ?? {};
      state.team1.score = t1.score ?? t1.runs ?? 0;
      state.team1.shots = t1.shots ?? 0;
      state.team1.possession = t1.possession ?? 50;
      state.team2.score = t2.score ?? t2.runs ?? 0;
      state.team2.shots = t2.shots ?? 0;
      state.team2.possession = t2.possession ?? 50;
      if (payload.currentPeriod) {
        state.currentPeriod = payload.currentPeriod;
      }
      continue;
    }

    if (ev.type === 'stat_update') {
      const payload = ev.payload as unknown as FootballStatUpdatePayload;
      if (payload.team1Shots !== undefined) state.team1.shots = payload.team1Shots;
      if (payload.team2Shots !== undefined) state.team2.shots = payload.team2Shots;
      if (payload.team1Possession !== undefined) state.team1.possession = payload.team1Possession;
      if (payload.team2Possession !== undefined) state.team2.possession = payload.team2Possession;
      continue;
    }

    if (ev.type === 'period_start') {
      const payload = ev.payload as unknown as FootballPeriodStartPayload;
      state.currentPeriod = payload.period;
      if (payload.startMinute !== undefined) {
        state.minute = Math.max(state.minute, payload.startMinute);
      }
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.startMinute ?? state.minute,
        summary: payload.label ? `${payload.label} started` : `Period ${payload.period} started`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'period_end') {
      const payload = ev.payload as unknown as FootballPeriodEndPayload;
      state.minute = Math.max(state.minute, payload.minute);
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.minute,
        summary: `Period ${payload.period} ended`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'added_time') {
      const payload = ev.payload as unknown as FootballAddedTimePayload;
      state.addedTimeByPeriod[payload.period] = payload.minutes;
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: state.minute,
        summary: `+${payload.minutes} min added time`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'goal') {
      const payload = ev.payload as unknown as FootballGoalPayload;
      state.minute = Math.max(state.minute, payload.minute);
      state[payload.side].score += 1;
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.minute,
        addedMinute: payload.addedMinute,
        side: payload.side,
        summary: payload.scorerName ? `Goal: ${payload.scorerName}` : 'Goal',
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'card') {
      const payload = ev.payload as unknown as FootballCardPayload;
      state.minute = Math.max(state.minute, payload.minute);
      if (payload.cardType === 'yellow') {
        state[payload.side].yellowCards += 1;
      } else if (payload.cardType === 'red') {
        state[payload.side].redCards += 1;
      } else if (payload.cardType === 'second_yellow') {
        state[payload.side].yellowCards += 1;
        state[payload.side].redCards += 1;
      }
      state.cards.push({ ...payload, seq: ev.seq, period: ev.period });
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.minute,
        addedMinute: payload.addedMinute,
        side: payload.side,
        summary: `${payload.cardType.replace('_', ' ')} card${payload.playerName ? `: ${payload.playerName}` : ''}`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'substitution') {
      const payload = ev.payload as unknown as FootballSubstitutionPayload;
      state.minute = Math.max(state.minute, payload.minute);
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.minute,
        addedMinute: payload.addedMinute,
        side: payload.side,
        summary: `Substitution${payload.playerInName && payload.playerOutName ? `: ${payload.playerInName} for ${payload.playerOutName}` : ''}`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'var_decision') {
      const payload = ev.payload as unknown as FootballVarDecisionPayload;
      state.minute = Math.max(state.minute, payload.minute);
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: payload.minute,
        side: payload.side,
        summary: `VAR (${payload.outcome}): ${payload.decision}`,
        payload: ev.payload,
      });
      continue;
    }

    if (ev.type === 'penalty_shootout_kick') {
      const payload = ev.payload as unknown as FootballPenaltyShootoutKickPayload;
      state.shootout[payload.side].push({ ...payload, seq: ev.seq });
      if (payload.scored) {
        state[payload.side].shootoutScore += 1;
      }
      state.timeline.push({
        seq: ev.seq,
        period: ev.period,
        type: ev.type,
        minute: state.minute,
        side: payload.side,
        summary: `Shootout R${payload.round}: ${payload.scored ? 'Scored' : 'Missed'}${payload.playerName ? ` (${payload.playerName})` : ''}`,
        payload: ev.payload,
      });
    }
  }

  return state;
}
