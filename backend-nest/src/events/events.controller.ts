import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { EventsService } from './events.service';
import { MatchLockService } from './match-lock.service';
import { MatchSetupService } from './match-setup.service';
import { CreateEventDto } from './dto/create-event.dto';
import { VoidEventDto } from './dto/void-event.dto';
import { AcquireLockDto } from './dto/acquire-lock.dto';
import { SetPlayingXiDto } from './dto/set-playing-xi.dto';
import { SetTossDto } from './dto/set-toss.dto';
import { SetOpeningDto } from './dto/set-opening.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../database/entities/user.entity';
import { CurrentUser } from '../auth/current-user.decorator';

interface AuthUser {
  id: number;
  role: UserRole;
  username?: string;
}

@Controller('matches')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly matchLockService: MatchLockService,
    private readonly matchSetupService: MatchSetupService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Put(':id/playing-xi')
  async setPlayingXi(
    @Param('id', ParseIntPipe) matchId: number,
    @Body() dto: SetPlayingXiDto,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.matchSetupService.setPlayingXi(matchId, user.id, dto);
    return { success: true, ...result };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/toss')
  async setToss(
    @Param('id', ParseIntPipe) matchId: number,
    @Body() dto: SetTossDto,
    @CurrentUser() user: AuthUser,
  ) {
    const toss = await this.matchSetupService.setToss(matchId, user.id, dto);
    return { success: true, toss };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/opening')
  async setOpening(
    @Param('id', ParseIntPipe) matchId: number,
    @Body() dto: SetOpeningDto,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.matchSetupService.setOpening(matchId, user.id, dto);
    return { success: true, ...result };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/lock')
  async acquireLock(
    @Param('id', ParseIntPipe) matchId: number,
    @Body() dto: AcquireLockDto,
    @CurrentUser() user: AuthUser,
  ) {
    const lock = await this.matchLockService.acquireLock(matchId, user.id, {
      takeover: Boolean(dto?.takeover),
    });
    return { success: true, lock };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/lock/heartbeat')
  async heartbeat(
    @Param('id', ParseIntPipe) matchId: number,
    @CurrentUser() user: AuthUser,
  ) {
    const lock = await this.matchLockService.heartbeat(matchId, user.id);
    return { success: true, lock };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Delete(':id/lock')
  async releaseLock(
    @Param('id', ParseIntPipe) matchId: number,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.matchLockService.releaseLock(
      matchId,
      user.id,
      user.role === UserRole.ADMIN,
    );
    return { success: true, ...result };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/events')
  async appendEvent(
    @Param('id', ParseIntPipe) matchId: number,
    @Body() dto: CreateEventDto,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.eventsService.appendEvent({
      matchId,
      period: dto.period,
      type: dto.type,
      payload: dto.payload,
      clientEventId: dto.client_event_id ?? null,
      createdBy: user.id,
      requireLock: true,
      validateRules: true,
    });
    return { success: true, ...result };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/events/:eventId/void')
  async voidEvent(
    @Param('id', ParseIntPipe) matchId: number,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: VoidEventDto,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.eventsService.voidEvent(
      matchId,
      eventId,
      user.id,
      dto.reason,
      { requireLock: true },
    );
    return { success: true, ...result };
  }

  @Get(':id/state')
  async getState(@Param('id', ParseIntPipe) matchId: number) {
    const [state, lock] = await Promise.all([
      this.eventsService.getDerivedState(matchId),
      this.matchLockService.getLockStatus(matchId),
    ]);
    return { success: true, match_id: matchId, lock, state };
  }

  @Get(':id/scorecard')
  async getScorecard(@Param('id', ParseIntPipe) matchId: number) {
    const scorecard = await this.eventsService.getScorecard(matchId);
    return { success: true, ...scorecard };
  }

  @Get(':id/commentary')
  async getCommentary(@Param('id', ParseIntPipe) matchId: number) {
    const commentary = await this.eventsService.getCommentary(matchId);
    return { success: true, ...commentary };
  }
}
