import {
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Player } from '../database/entities/player.entity';
import { Match } from '../database/entities/match.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { CreatePlayerDto, UpdatePlayerScoreDto } from './dto/create-player.dto';
import { BatchCreatePlayersDto } from './dto/batch-players.dto';
import { ScoresGateway } from '../realtime/scores.gateway';

@Injectable()
export class PlayersService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Player)
    private readonly playerRepository: Repository<Player>,
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @Optional()
    private readonly scoresGateway?: ScoresGateway,
  ) {}

  private async lockMatchInTx(manager: EntityManager, matchId: number): Promise<Match> {
    const match = await manager
      .getRepository(Match)
      .createQueryBuilder('m')
      .setLock('pessimistic_write')
      .where('m.id = :id', { id: matchId })
      .getOne();

    if (!match) {
      throw new NotFoundException(`Match with ID ${matchId} not found`);
    }
    return match;
  }

  private async isEventDrivenInTx(manager: EntityManager, matchId: number): Promise<boolean> {
    const count = await manager.getRepository(MatchEvent).count({
      where: { match_id: matchId },
    });
    return count > 0;
  }

  async getPlayersByMatch(matchId: number, team?: string) {
    const match = await this.matchRepository.findOne({ where: { id: matchId } });
    if (!match) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    const where: Record<string, unknown> = { match_id: matchId };
    if (team) {
      where.team = team;
    }

    const players = await this.playerRepository.find({
      where,
      order: { id: 'ASC' },
    });

    return {
      success: true,
      match_id: matchId,
      team1: match.team1,
      team2: match.team2,
      players,
    };
  }

  async addPlayer(dto: CreatePlayerDto) {
    const { savedPlayer, updatedMatch } = await this.dataSource.transaction(async (manager) => {
      const match = await this.lockMatchInTx(manager, dto.match_id);
      const isEventDriven = await this.isEventDrivenInTx(manager, match.id);

      if (isEventDriven && (dto.score || 0) > 0) {
        throw new ConflictException(
          'This match uses event-driven scoring. Add players with score 0 and record runs/goals via match events.',
        );
      }

      const playerRepo = manager.getRepository(Player);
      const player = playerRepo.create({
        match_id: dto.match_id,
        team: dto.team,
        name: dto.name,
        role: dto.role || 'Player',
        score: dto.score || 0,
        sport: dto.sport || match.sport,
      });

      const saved = await playerRepo.save(player);
      let savedMatch: Match | null = null;

      if (!isEventDriven && saved.score > 0) {
        if (dto.team === match.team1) {
          match.team1_score = (match.team1_score || 0) + saved.score;
          savedMatch = await manager.getRepository(Match).save(match);
        } else if (dto.team === match.team2) {
          match.team2_score = (match.team2_score || 0) + saved.score;
          savedMatch = await manager.getRepository(Match).save(match);
        }
      }

      return { savedPlayer: saved, updatedMatch: savedMatch };
    });

    if (updatedMatch) {
      this.scoresGateway?.emitMatchUpdate(updatedMatch);
    }

    return {
      success: true,
      message: 'Player added successfully',
      player: savedPlayer,
    };
  }

  async updatePlayerScore(id: number, dto: UpdatePlayerScoreDto) {
    const { player, updatedMatch } = await this.dataSource.transaction(async (manager) => {
      const existingPlayer = await manager.getRepository(Player).findOne({ where: { id } });
      if (!existingPlayer) {
        throw new NotFoundException(`Player with ID ${id} not found`);
      }

      // Lock the match row first so concurrent updates serialize cleanly
      const match = await this.lockMatchInTx(manager, existingPlayer.match_id);
      const isEventDriven = await this.isEventDrivenInTx(manager, match.id);
      if (isEventDriven) {
        throw new ConflictException(
          'This match uses event-driven scoring. Player stats are derived from match events and cannot be edited via PUT /players/:id/score.',
        );
      }

      // Re-read player after acquiring match lock to compute exact score differential
      const lockedPlayer = await manager.getRepository(Player).findOne({ where: { id } });
      if (!lockedPlayer) {
        throw new NotFoundException(`Player with ID ${id} not found`);
      }

      const scoreDifference = dto.score - (lockedPlayer.score || 0);
      lockedPlayer.score = dto.score;
      const savedPlayer = await manager.getRepository(Player).save(lockedPlayer);

      let savedMatch: Match | null = null;
      if (scoreDifference !== 0) {
        if (savedPlayer.team === match.team1) {
          match.team1_score = Math.max(0, (match.team1_score || 0) + scoreDifference);
          savedMatch = await manager.getRepository(Match).save(match);
        } else if (savedPlayer.team === match.team2) {
          match.team2_score = Math.max(0, (match.team2_score || 0) + scoreDifference);
          savedMatch = await manager.getRepository(Match).save(match);
        }
      }

      return { player: savedPlayer, updatedMatch: savedMatch };
    });

    if (updatedMatch) {
      this.scoresGateway?.emitMatchUpdate(updatedMatch);
    }

    return {
      success: true,
      message: 'Player score updated successfully',
      player,
    };
  }

  async deletePlayer(id: number) {
    const updatedMatch = await this.dataSource.transaction(async (manager) => {
      const existingPlayer = await manager.getRepository(Player).findOne({ where: { id } });
      if (!existingPlayer) {
        throw new NotFoundException(`Player with ID ${id} not found`);
      }

      const match = await this.lockMatchInTx(manager, existingPlayer.match_id);
      const isEventDriven = await this.isEventDrivenInTx(manager, match.id);

      const lockedPlayer = await manager.getRepository(Player).findOne({ where: { id } });
      if (!lockedPlayer) {
        throw new NotFoundException(`Player with ID ${id} not found`);
      }

      const scoreToDeduct = lockedPlayer.score || 0;
      const team = lockedPlayer.team;

      await manager.getRepository(Player).remove(lockedPlayer);

      if (!isEventDriven && scoreToDeduct > 0) {
        if (team === match.team1) {
          match.team1_score = Math.max(0, (match.team1_score || 0) - scoreToDeduct);
          return manager.getRepository(Match).save(match);
        } else if (team === match.team2) {
          match.team2_score = Math.max(0, (match.team2_score || 0) - scoreToDeduct);
          return manager.getRepository(Match).save(match);
        }
      }

      return null;
    });

    if (updatedMatch) {
      this.scoresGateway?.emitMatchUpdate(updatedMatch);
    }

    return {
      success: true,
      message: 'Player deleted successfully',
    };
  }

  async batchCreatePlayers(dto: BatchCreatePlayersDto) {
    const { createdPlayers, updatedMatch } = await this.dataSource.transaction(async (manager) => {
      const match = await this.lockMatchInTx(manager, dto.match_id);
      const isEventDriven = await this.isEventDrivenInTx(manager, match.id);

      const playerRepo = manager.getRepository(Player);
      const created: Player[] = [];

      const createSide = async (
        teamData: { name: string; players: Array<{ name: string; role: string; score?: number }> } | undefined,
        side: 'team1' | 'team2',
      ) => {
        if (!teamData?.players || !Array.isArray(teamData.players)) return;
        for (const p of teamData.players) {
          const score = p.score || 0;
          if (isEventDriven && score > 0) {
            throw new ConflictException(
              'This match uses event-driven scoring. Batch-created players must have score 0.',
            );
          }
          const player = playerRepo.create({
            match_id: match.id,
            team: teamData.name,
            name: p.name,
            role: p.role,
            score,
            sport: dto.sport,
          });
          const saved = await playerRepo.save(player);
          created.push(saved);
          if (!isEventDriven && saved.score > 0) {
            if (side === 'team1') {
              match.team1_score = (match.team1_score || 0) + saved.score;
            } else {
              match.team2_score = (match.team2_score || 0) + saved.score;
            }
          }
        }
      };

      await createSide(dto.team1, 'team1');
      await createSide(dto.team2, 'team2');

      const savedMatch = await manager.getRepository(Match).save(match);
      return { createdPlayers: created, updatedMatch: savedMatch };
    });

    this.scoresGateway?.emitMatchUpdate(updatedMatch);

    return {
      success: true,
      message: `${createdPlayers.length} players added successfully`,
      players: createdPlayers,
    };
  }
}
