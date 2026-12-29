import { Global, Module } from '@nestjs/common';
import { ScoresGateway } from './scores.gateway';

@Global()
@Module({
  providers: [ScoresGateway],
  exports: [ScoresGateway],
})
export class RealtimeModule {}
