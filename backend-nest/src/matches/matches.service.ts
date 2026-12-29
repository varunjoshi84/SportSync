import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like } from 'typeorm';
import { Match, MatchSport, MatchStatus } from '../database/entities/match.entity';
import { Favorite } from '../database/entities/favorite.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { CreateMatchDto } from './dto/create-match.dto';
import { UpdateMatchDto } from './dto/update-match.dto';
import { ScoresGateway } from '../realtime/scores.gateway';

const DIRECT_SCORE_FIELDS: Array<keyof UpdateMatchDto> = [
  'team1_score',
  'team2_score',
  'team1_wickets',
  'team2_wickets',
  'team1_overs',
  'team2_overs',
  'team1_shots',
  'team2_shots',
  'team1_possession',
  'team2_possession',
];

@Injectable()
export class MatchesService {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepository: Repository<Match>,
    @InjectRepository(Favorite)
    private readonly favoriteRepository: Repository<Favorite>,
    @Optional()
    @InjectRepository(MatchEvent)
    private readonly eventRepository?: Repository<MatchEvent>,
    @Optional()
    private readonly scoresGateway?: ScoresGateway,
  ) {}

  determineWinner(team1Score: number, team2Score: number, team1: string, team2: string): string | null {
    if (team1Score > team2Score) {
      return team1;
    } else if (team2Score > team1Score) {
      return team2;
    } else if (team1Score === team2Score) {
      return 'Draw';
    }
    return null;
  }

  async getMatches(
    sport?: MatchSport,
    status?: MatchStatus,
    search?: string,
    userId?: number,
  ) {
    const query = this.matchRepository.createQueryBuilder('match')
      .leftJoinAndSelect('match.players', 'players')
      .orderBy('match.match_time', 'DESC');

    if (sport) {
      query.andWhere('match.sport = :sport', { sport });
    }

    if (status) {
      query.andWhere('match.status = :status', { status });
    }

    if (search) {
      query.andWhere(
        '(LOWER(match.team1) LIKE :search OR LOWER(match.team2) LIKE :search OR LOWER(match.venue) LIKE :search)',
        { search: `%${search.toLowerCase()}%` },
      );
    }

    const matches = await query.getMany();

    // Attach is_favorite flag if user is logged in
    if (userId) {
      const userFavorites = await this.favoriteRepository.find({
        where: { user_id: userId },
      });
      const favoriteMatchIds = new Set(userFavorites.map((f) => f.match_id));

      return matches.map((m) => ({
        ...m,
        is_favorite: favoriteMatchIds.has(m.id),
      }));
    }

    return matches.map((m) => ({
      ...m,
      is_favorite: false,
    }));
  }

  async getLiveMatches(sport?: MatchSport, userId?: number) {
    const query = this.matchRepository.createQueryBuilder('match')
      .leftJoinAndSelect('match.players', 'players')
      .where('match.status = :status', { status: MatchStatus.LIVE })
      .orderBy('match.match_time', 'DESC');

    if (sport) {
      query.andWhere('match.sport = :sport', { sport });
    }

    const matches = await query.getMany();

    if (userId) {
      const userFavorites = await this.favoriteRepository.find({
        where: { user_id: userId },
      });
      const favoriteMatchIds = new Set(userFavorites.map((f) => f.match_id));

      return matches.map((m) => ({
        ...m,
        is_favorite: favoriteMatchIds.has(m.id),
      }));
    }

    return matches.map((m) => ({
      ...m,
      is_favorite: false,
    }));
  }

  async getMatchById(id: number, userId?: number) {
    const match = await this.matchRepository.findOne({
      where: { id },
      relations: ['players'],
    });

    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    let isFavorite = false;
    if (userId) {
      const fav = await this.favoriteRepository.findOne({
        where: { user_id: userId, match_id: id },
      });
      isFavorite = !!fav;
    }

    // Split players into team1 and team2
    const team1Players = match.players.filter((p) => p.team === match.team1);
    const team2Players = match.players.filter((p) => p.team === match.team2);

    return {
      ...match,
      is_favorite: isFavorite,
      team1_players: team1Players,
      team2_players: team2Players,
    };
  }

  async createMatch(dto: CreateMatchDto) {
    const match = this.matchRepository.create({
      ...dto,
      match_time: new Date(dto.match_time),
      status: dto.status || MatchStatus.UPCOMING,
      team1_score: dto.team1_score || 0,
      team2_score: dto.team2_score || 0,
    });

    if (match.status === MatchStatus.COMPLETED) {
      match.winner =
        this.determineWinner(
          match.team1_score,
          match.team2_score,
          match.team1,
          match.team2,
        ) ?? match.winner;
    }

    const saved = await this.matchRepository.save(match);
    this.scoresGateway?.emitMatchUpdate(saved);
    return {
      success: true,
      message: 'Match added successfully!',
      match: saved,
    };
  }

  async updateMatch(id: number, dto: UpdateMatchDto) {
    const match = await this.matchRepository.findOne({ where: { id } });
    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    if (
      (dto.team1 !== undefined && dto.team1 !== match.team1) ||
      (dto.team2 !== undefined && dto.team2 !== match.team2)
    ) {
      throw new BadRequestException(
        'Team names cannot be edited once a match is created.',
      );
    }

    const hasDirectScoreUpdate = DIRECT_SCORE_FIELDS.some(
      (field) => dto[field] !== undefined && dto[field] !== null && Number(dto[field]) !== Number(match[field]),
    );
    if (hasDirectScoreUpdate && this.eventRepository) {
      const eventCount = await this.eventRepository.count({ where: { match_id: id } });
      if (eventCount > 0) {
        throw new ConflictException(
          'This match uses event-driven scoring. Update scores via match events instead of PUT /matches/:id.',
        );
      }
    }

    // Merge non-undefined values (excluding immutable team names)
    const mutableMatch = match as unknown as Record<string, unknown>;
    const dtoRecord = dto as Record<string, unknown>;
    Object.keys(dtoRecord).forEach((key) => {
      if (key === 'team1' || key === 'team2') return;
      const val = dtoRecord[key];
      if (val !== undefined && val !== null) {
        if (key === 'match_time') {
          match.match_time = new Date(val as string | number | Date);
        } else {
          mutableMatch[key] = val;
        }
      }
    });

    // Auto calculate winner if status is completed
    if (match.status === MatchStatus.COMPLETED) {
      match.winner =
        this.determineWinner(
          match.team1_score,
          match.team2_score,
          match.team1,
          match.team2,
        ) ?? match.winner;
    }

    const saved = await this.matchRepository.save(match);
    this.scoresGateway?.emitMatchUpdate(saved);
    return {
      success: true,
      message: 'Match updated successfully!',
      match: saved,
    };
  }

  async deleteMatch(id: number) {
    const match = await this.matchRepository.findOne({ where: { id } });
    if (!match) {
      throw new NotFoundException(`Match with ID ${id} not found`);
    }

    await this.matchRepository.remove(match);
    return {
      success: true,
      message: 'Match deleted successfully!',
    };
  }
}
