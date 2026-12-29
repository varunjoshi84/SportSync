import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { Match, MatchSport } from '../database/entities/match.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { Player } from '../database/entities/player.entity';
import { MatchSquad } from '../database/entities/match-squad.entity';
import { CricketMatchState, foldCricketEvents } from './cricket-state';
import { FootballMatchState, foldFootballEvents } from './football-state';
import { validateEventPayload } from './event-validator';
import { MatchLockService } from './match-lock.service';
import { ScoresGateway } from '../realtime/scores.gateway';
import {
  CricketDeliveryPayload,
  CricketInningsEndPayload,
  CricketInningsStartPayload,
  legalBallsToOversString,
} from './event-types';

export interface AppendEventInput {
  matchId: number;
  period: number;
  type: string;
  payload: Record<string, unknown>;
  clientEventId?: string | null;
  createdBy?: number | null;
  requireLock?: boolean;
  validateRules?: boolean;
}

export type DerivedMatchState = CricketMatchState | FootballMatchState;

export interface CommentaryItem {
  id: string;
  seq: number;
  period: number;
  type: string;
  marker: string;
  text: string;
  isWicket?: boolean;
  isBoundary?: boolean;
  isGoal?: boolean;
  created_at: Date;
}

const MAX_SEQ_CONFLICT_RETRIES = 3;

function isPgUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === '23505';
}

@Injectable()
export class EventsService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(MatchEvent)
    private readonly eventRepository: Repository<MatchEvent>,
    private readonly matchLockService: MatchLockService,
    @Optional()
    private readonly scoresGateway?: ScoresGateway,
  ) {}

  async appendEvent(input: AppendEventInput): Promise<{
    event: MatchEvent;
    duplicate: boolean;
    state: DerivedMatchState;
  }> {
    let lastError: unknown;

    for (let attempt = 0; attempt < MAX_SEQ_CONFLICT_RETRIES; attempt += 1) {
      try {
        const txResult = await this.dataSource.transaction(async (manager) => {
          const match = await manager
            .getRepository(Match)
            .createQueryBuilder('m')
            .setLock('pessimistic_write')
            .where('m.id = :id', { id: input.matchId })
            .getOne();

          if (!match) {
            throw new NotFoundException(`Match ${input.matchId} not found`);
          }

          if (input.requireLock) {
            if (!input.createdBy) {
              throw new BadRequestException('Authenticated user is required to score.');
            }
            await this.matchLockService.assertActiveLockInTx(
              manager,
              input.matchId,
              input.createdBy,
            );
          }

          const validatedPayload = validateEventPayload(
            match.sport,
            input.type,
            input.payload,
          );

          if (input.clientEventId) {
            const existing = await manager.getRepository(MatchEvent).findOne({
              where: {
                match_id: input.matchId,
                client_event_id: input.clientEventId,
              },
            });
            if (existing) {
              const state = await this.foldAndProjectInTx(manager, match);
              return { event: existing, duplicate: true, state, match };
            }
          }

          if (input.validateRules !== false && match.sport === MatchSport.CRICKET) {
            await this.validateCricketRulesInTx(
              manager,
              match,
              input.period,
              input.type,
              validatedPayload,
            );
          }

          const rawMax = await manager
            .getRepository(MatchEvent)
            .createQueryBuilder('e')
            .select('COALESCE(MAX(e.seq), 0)', 'maxSeq')
            .where('e.match_id = :matchId', { matchId: input.matchId })
            .getRawOne<{ maxSeq: string | number }>();

          const nextSeq = Number(rawMax?.maxSeq ?? 0) + 1;

          const eventRepo = manager.getRepository(MatchEvent);
          const created = eventRepo.create({
            match_id: input.matchId,
            period: input.period,
            seq: nextSeq,
            client_event_id: input.clientEventId ?? null,
            type: input.type,
            payload: validatedPayload,
            created_by: input.createdBy ?? null,
          });
          const savedEvent = await eventRepo.save(created);

          let state = await this.foldAndProjectInTx(manager, match);

          // Auto-create innings_end when a delivery completes the innings
          if (
            match.sport === MatchSport.CRICKET &&
            input.type === 'delivery' &&
            state.sport === 'cricket'
          ) {
            const inn = state.innings[input.period];
            if (inn?.isCompleted) {
              const autoEnd = eventRepo.create({
                match_id: input.matchId,
                period: input.period,
                seq: nextSeq + 1,
                client_event_id: null,
                type: 'innings_end',
                payload: {
                  inningsNumber: input.period,
                  reason: inn.completionReason ?? 'other',
                  autoCreated: true,
                },
                created_by: input.createdBy ?? null,
              });
              await eventRepo.save(autoEnd);
              state = await this.foldAndProjectInTx(manager, match);
            }
          }

          return { event: savedEvent, duplicate: false, state, match };
        });

        if (!txResult.duplicate) {
          this.scoresGateway?.emitMatchUpdate(txResult.match, txResult.state);
        }
        return {
          event: txResult.event,
          duplicate: txResult.duplicate,
          state: txResult.state,
        };
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          lastError = err;
          continue;
        }
        throw err;
      }
    }

    throw new ConflictException(
      `Failed to assign event sequence after ${MAX_SEQ_CONFLICT_RETRIES} attempts: ${String(lastError)}`,
    );
  }

  async voidEvent(
    matchId: number,
    eventId: string,
    voidedBy: number | null,
    reason: string,
    options: { requireLock?: boolean } = {},
  ): Promise<{ event: MatchEvent; state: DerivedMatchState }> {
    if (!reason || reason.trim().length === 0) {
      throw new BadRequestException('Void reason is required');
    }

    const txResult = await this.dataSource.transaction(async (manager) => {
      const match = await manager
        .getRepository(Match)
        .createQueryBuilder('m')
        .setLock('pessimistic_write')
        .where('m.id = :id', { id: matchId })
        .getOne();

      if (!match) {
        throw new NotFoundException(`Match ${matchId} not found`);
      }

      if (options.requireLock) {
        if (!voidedBy) {
          throw new BadRequestException('Authenticated user is required to void events.');
        }
        await this.matchLockService.assertActiveLockInTx(manager, matchId, voidedBy);
      }

      const eventRepo = manager.getRepository(MatchEvent);
      const event = await eventRepo.findOne({
        where: { id: eventId, match_id: matchId },
      });
      if (!event) {
        throw new NotFoundException(`Event ${eventId} not found for match ${matchId}`);
      }
      if (event.voided_at) {
        throw new BadRequestException(`Event ${eventId} is already voided`);
      }
      if (event.type === 'baseline_snapshot') {
        throw new ConflictException('Baseline snapshot events cannot be voided.');
      }

      const activeDesc = await eventRepo.find({
        where: { match_id: matchId, voided_at: IsNull() },
        order: { seq: 'DESC' },
        take: 2,
      });
      const latestNonVoided = activeDesc[0];
      const secondLatest = activeDesc[1];

      const isAutoInningsEndPair =
        latestNonVoided?.type === 'innings_end' &&
        latestNonVoided.payload?.autoCreated === true &&
        (latestNonVoided.id === event.id || secondLatest?.id === event.id);

      if (latestNonVoided && latestNonVoided.id !== event.id && !isAutoInningsEndPair) {
        throw new ConflictException(
          `Only the most recent non-voided event (seq #${latestNonVoided.seq}) can be voided. Void newer events first.`,
        );
      }

      const now = new Date();
      const trimmedReason = reason.trim();

      if (isAutoInningsEndPair && latestNonVoided && secondLatest) {
        latestNonVoided.voided_at = now;
        latestNonVoided.voided_by = voidedBy;
        latestNonVoided.void_reason = trimmedReason;
        secondLatest.voided_at = now;
        secondLatest.voided_by = voidedBy;
        secondLatest.void_reason = trimmedReason;
        await eventRepo.save([latestNonVoided, secondLatest]);
        const state = await this.foldAndProjectInTx(manager, match);
        return {
          event: event.id === latestNonVoided.id ? latestNonVoided : secondLatest,
          state,
          match,
        };
      }

      event.voided_at = now;
      event.voided_by = voidedBy;
      event.void_reason = trimmedReason;
      const saved = await eventRepo.save(event);

      const state = await this.foldAndProjectInTx(manager, match);
      return { event: saved, state, match };
    });

    this.scoresGateway?.emitMatchUpdate(txResult.match, txResult.state);
    return { event: txResult.event, state: txResult.state };
  }

  async getDerivedState(matchId: number): Promise<DerivedMatchState> {
    const match = await this.matchRepository.findOne({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    const events = await this.eventRepository.find({
      where: { match_id: matchId, voided_at: IsNull() },
      order: { seq: 'ASC' },
    });

    return this.foldForMatch(match, events);
  }

  async getScorecard(matchId: number) {
    const match = await this.matchRepository.findOne({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    const events = await this.eventRepository.find({
      where: { match_id: matchId, voided_at: IsNull() },
      order: { seq: 'ASC' },
    });

    const state = this.foldForMatch(match, events);
    const lock = await this.matchLockService.getLockStatus(matchId);

    if (state.sport === 'cricket') {
      const innings = Object.values(state.innings)
        .sort((a, b) => a.inningsNumber - b.inningsNumber)
        .map((inn) => ({
          ...inn,
          batters: Object.values(inn.batters),
          bowlers: Object.values(inn.bowlers),
        }));

      return {
        match_id: match.id,
        sport: match.sport,
        team1: match.team1,
        team2: match.team2,
        status: match.status,
        lock,
        state,
        innings,
      };
    }

    return {
      match_id: match.id,
      sport: match.sport,
      team1: match.team1,
      team2: match.team2,
      status: match.status,
      lock,
      state,
    };
  }

  async getCommentary(matchId: number): Promise<{
    match_id: number;
    sport: MatchSport;
    commentary: CommentaryItem[];
  }> {
    const match = await this.matchRepository.findOne({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    const events = await this.eventRepository.find({
      where: { match_id: matchId, voided_at: IsNull() },
      order: { seq: 'ASC' },
    });

    const commentary: CommentaryItem[] = [];

    if (match.sport === MatchSport.CRICKET) {
      let legalBalls = 0;
      let currentPeriod = 1;

      for (const ev of events) {
        if (ev.period !== currentPeriod) {
          currentPeriod = ev.period;
          legalBalls = 0;
        }
        if (ev.type === 'baseline_snapshot') {
          const t1 = (ev.payload.team1 as { legalBalls?: number } | undefined)?.legalBalls ?? 0;
          const t2 = (ev.payload.team2 as { legalBalls?: number } | undefined)?.legalBalls ?? 0;
          legalBalls = ev.period === 2 ? t2 : t1;
          commentary.push({
            id: ev.id,
            seq: ev.seq,
            period: ev.period,
            type: ev.type,
            marker: legalBallsToOversString(legalBalls),
            text: 'Baseline match snapshot recorded.',
            created_at: ev.created_at,
          });
          continue;
        }

        if (ev.type === 'delivery') {
          const p = ev.payload as unknown as CricketDeliveryPayload;
          const isLegal = p.extraType !== 'wd' && p.extraType !== 'nb';
          if (isLegal) legalBalls += 1;
          const marker = legalBallsToOversString(legalBalls);
          const bowler = p.bowlerName ?? `Bowler #${p.bowlerId}`;
          const batter = p.batterName ?? `Batter #${p.batterId}`;
          const totalRuns =
            (p.runsOffBat ?? 0) +
            (p.extraRuns ?? 0) +
            (p.byeRuns ?? 0) +
            (p.legByeRuns ?? 0);

          let text = `${bowler} to ${batter}, `;
          if (p.wicket) {
            text += `OUT (${p.wicket.kind.replace('_', ' ')})!`;
          } else if (p.extraType === 'wd') {
            text += `${p.extraRuns ?? 1} wide(s).`;
          } else if (p.extraType === 'nb') {
            text += `NO BALL, ${totalRuns} run(s) total.`;
          } else if (p.runsOffBat === 6) {
            text += 'SIX!';
          } else if (p.runsOffBat === 4) {
            text += 'FOUR!';
          } else {
            text += `${totalRuns} run(s).`;
          }

          commentary.push({
            id: ev.id,
            seq: ev.seq,
            period: ev.period,
            type: ev.type,
            marker,
            text,
            isWicket: Boolean(p.wicket),
            isBoundary: p.runsOffBat === 4 || p.runsOffBat === 6,
            created_at: ev.created_at,
          });
          continue;
        }

        commentary.push({
          id: ev.id,
          seq: ev.seq,
          period: ev.period,
          type: ev.type,
          marker: legalBallsToOversString(legalBalls),
          text: `${ev.type.replace(/_/g, ' ')}`,
          created_at: ev.created_at,
        });
      }
    } else {
      const fbState = foldFootballEvents(events);
      for (const item of fbState.timeline) {
        const ev = events.find((e) => e.seq === item.seq);
        commentary.push({
          id: ev?.id ?? String(item.seq),
          seq: item.seq,
          period: item.period,
          type: item.type,
          marker: item.addedMinute ? `${item.minute}+${item.addedMinute}'` : `${item.minute}'`,
          text: item.summary,
          isGoal: item.type === 'goal',
          created_at: ev?.created_at ?? new Date(),
        });
      }
    }

    return {
      match_id: match.id,
      sport: match.sport,
      commentary: commentary.reverse(),
    };
  }

  private async validateCricketRulesInTx(
    manager: EntityManager,
    match: Match,
    period: number,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const activeEvents = await manager.getRepository(MatchEvent).find({
      where: { match_id: match.id, voided_at: IsNull() },
      order: { seq: 'ASC' },
    });
    const currentState = foldCricketEvents(activeEvents, {
      defaultOversLimit: match.overs_limit ?? null,
    });

    if (type === 'innings_start') {
      const p = payload as unknown as CricketInningsStartPayload;
      const existing = currentState.innings[p.inningsNumber];
      if (existing && !existing.isCompleted && (existing.legalBalls > 0 || existing.runs > 0)) {
        throw new BadRequestException(
          `Innings ${p.inningsNumber} is already in progress. End it before starting again.`,
        );
      }
      return;
    }

    if (type === 'innings_end') {
      const p = payload as unknown as CricketInningsEndPayload;
      const existing = currentState.innings[p.inningsNumber];
      if (!existing) {
        throw new BadRequestException(
          `Cannot end innings ${p.inningsNumber} because it has not started.`,
        );
      }
      if (existing.isCompleted) {
        throw new BadRequestException(
          `Innings ${p.inningsNumber} is already completed (${existing.completionReason ?? 'ended'}).`,
        );
      }
      return;
    }

    if (type === 'delivery') {
      const p = payload as unknown as CricketDeliveryPayload;
      const currentInnings = currentState.innings[period];
      if (currentInnings?.isCompleted) {
        throw new BadRequestException(
          `Cannot record delivery: innings ${period} is already completed (${currentInnings.completionReason ?? 'ended'}). Start the next innings or void the closing event.`,
        );
      }

      if (String(p.batterId) === String(p.nonStrikerId)) {
        throw new BadRequestException(
          'Striker and non-striker cannot be the same player. Select two different batters.',
        );
      }

      const battingSide = p.battingSide;
      const fieldingSide = battingSide === 'team1' ? 'team2' : 'team1';

      // Validate players exist in match and are in Playing XI for their respective teams
      await this.assertPlayersInPlayingXiInTx(manager, match.id, [
        { id: p.batterId, roleLabel: 'Striker', expectedSide: battingSide, sideLabel: 'batting team' },
        { id: p.nonStrikerId, roleLabel: 'Non-striker', expectedSide: battingSide, sideLabel: 'batting team' },
        { id: p.bowlerId, roleLabel: 'Bowler', expectedSide: fieldingSide, sideLabel: 'fielding team' },
      ]);

      if (p.wicket) {
        const outId = String(p.wicket.outPlayerId);
        if (outId !== String(p.batterId) && outId !== String(p.nonStrikerId)) {
          throw new BadRequestException(
            'wicket.outPlayerId must be either the current striker or non-striker.',
          );
        }

        if (p.wicket.newBatterId !== undefined) {
          const newId = String(p.wicket.newBatterId);
          await this.assertPlayersInPlayingXiInTx(manager, match.id, [
            { id: newId, roleLabel: 'New batter', expectedSide: battingSide, sideLabel: 'batting team' },
          ]);
          if (currentInnings?.batters[newId]?.isOut) {
            throw new BadRequestException(
              `New batter #${newId} is already out in innings ${period}. Select an available batter.`,
            );
          }
        }
      }
    }
  }

  private async assertPlayersInPlayingXiInTx(
    manager: EntityManager,
    matchId: number,
    checks: Array<{
      id: number | string;
      roleLabel: string;
      expectedSide?: 'team1' | 'team2';
      sideLabel?: string;
    }>,
  ): Promise<void> {
    const playerRepo = manager.getRepository(Player);
    const squadRepo = manager.getRepository(MatchSquad);

    for (const item of checks) {
      const numericId = Number(item.id);
      if (!Number.isInteger(numericId) || numericId <= 0) {
        throw new BadRequestException(
          `${item.roleLabel} ID "${String(item.id)}" must be a valid player ID in match ${matchId}.`,
        );
      }

      const player = await playerRepo.findOne({
        where: { id: numericId, match_id: matchId },
      });
      if (!player) {
        throw new BadRequestException(
          `${item.roleLabel} (player #${numericId}) does not exist in match ${matchId}. Add the player to the match first.`,
        );
      }

      const squadEntry = await squadRepo.findOne({
        where: { match_id: matchId, player_id: numericId, is_playing_xi: true },
      });
      if (!squadEntry) {
        const teamPart = item.sideLabel ? ` for the ${item.sideLabel}` : '';
        throw new BadRequestException(
          `${item.roleLabel} (${player.name}, #${numericId}) must be in the playing XI${teamPart} for match ${matchId}.`,
        );
      }

      if (item.expectedSide && squadEntry.team_side !== item.expectedSide) {
        const teamPart = item.sideLabel ? ` for the ${item.sideLabel}` : '';
        throw new BadRequestException(
          `${item.roleLabel} (${player.name}, #${numericId}) belongs to ${squadEntry.team_side}, but must be in the playing XI${teamPart} (${item.expectedSide}).`,
        );
      }
    }
  }

  private foldForMatch(match: Match, events: MatchEvent[]): DerivedMatchState {
    if (match.sport === MatchSport.CRICKET) {
      return foldCricketEvents(events, {
        defaultOversLimit: match.overs_limit ?? null,
      });
    }
    return foldFootballEvents(events);
  }

  private async foldAndProjectInTx(
    manager: EntityManager,
    match: Match,
  ): Promise<DerivedMatchState> {
    const activeEvents = await manager.getRepository(MatchEvent).find({
      where: { match_id: match.id, voided_at: IsNull() },
      order: { seq: 'ASC' },
    });

    const state = this.foldForMatch(match, activeEvents);

    if (state.sport === 'cricket') {
      match.team1_score = state.team1.runs;
      match.team2_score = state.team2.runs;
      match.team1_wickets = state.team1.wickets;
      match.team2_wickets = state.team2.wickets;
      match.team1_overs = state.team1.oversDecimal;
      match.team2_overs = state.team2.oversDecimal;
    } else {
      match.team1_score = state.team1.score;
      match.team2_score = state.team2.score;
      match.team1_shots = state.team1.shots;
      match.team2_shots = state.team2.shots;
      match.team1_possession = state.team1.possession;
      match.team2_possession = state.team2.possession;
    }

    await manager.getRepository(Match).save(match);
    return state;
  }
}
