import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { Match } from '../database/entities/match.entity';
import type { DerivedMatchState } from '../events/events.service';

export interface ScoreUpdatePayload {
  matchId: number;
  match: Partial<Match>;
  state?: DerivedMatchState;
  updatedAt: string;
}

const LIVE_ROOM = 'live';

function matchRoom(matchId: number): string {
  return `match:${matchId}`;
}

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
      : true,
    credentials: true,
  },
})
export class ScoresGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ScoresGateway.name);

  @WebSocketServer()
  server?: Server;

  handleConnection(client: Socket): void {
    this.logger.debug(`WebSocket client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`WebSocket client disconnected: ${client.id}`);
  }

  @SubscribeMessage('subscribe:live')
  async handleSubscribeLive(@ConnectedSocket() client: Socket): Promise<{ room: string }> {
    await client.join(LIVE_ROOM);
    return { room: LIVE_ROOM };
  }

  @SubscribeMessage('unsubscribe:live')
  async handleUnsubscribeLive(@ConnectedSocket() client: Socket): Promise<{ room: string }> {
    await client.leave(LIVE_ROOM);
    return { room: LIVE_ROOM };
  }

  @SubscribeMessage('subscribe:match')
  async handleSubscribeMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { matchId?: number | string } | number | string,
  ): Promise<{ room: string | null }> {
    const rawId = typeof body === 'object' && body !== null ? body.matchId : body;
    const matchId = Number(rawId);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return { room: null };
    }
    const room = matchRoom(matchId);
    await client.join(room);
    return { room };
  }

  @SubscribeMessage('unsubscribe:match')
  async handleUnsubscribeMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { matchId?: number | string } | number | string,
  ): Promise<{ room: string | null }> {
    const rawId = typeof body === 'object' && body !== null ? body.matchId : body;
    const matchId = Number(rawId);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return { room: null };
    }
    const room = matchRoom(matchId);
    await client.leave(room);
    return { room };
  }

  emitMatchUpdate(match: Match, state?: DerivedMatchState): void {
    if (!this.server) {
      return;
    }

    const payload: ScoreUpdatePayload = {
      matchId: match.id,
      match: {
        id: match.id,
        sport: match.sport,
        team1: match.team1,
        team2: match.team2,
        team1_score: match.team1_score,
        team2_score: match.team2_score,
        team1_wickets: match.team1_wickets,
        team2_wickets: match.team2_wickets,
        team1_overs: match.team1_overs,
        team2_overs: match.team2_overs,
        team1_shots: match.team1_shots,
        team2_shots: match.team2_shots,
        team1_possession: match.team1_possession,
        team2_possession: match.team2_possession,
        status: match.status,
        winner: match.winner,
        venue: match.venue,
        location: match.location,
        match_time: match.match_time,
        updated_at: match.updated_at,
      },
      ...(state ? { state } : {}),
      updatedAt: new Date().toISOString(),
    };

    this.server.to(LIVE_ROOM).to(matchRoom(match.id)).emit('score:update', payload);
  }
}
