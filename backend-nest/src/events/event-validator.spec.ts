import { BadRequestException } from '@nestjs/common';
import { validateEventPayload } from './event-validator';

describe('validateEventPayload', () => {
  it('accepts valid cricket delivery and football stat_update', () => {
    expect(() =>
      validateEventPayload('cricket', 'delivery', {
        battingSide: 'team1',
        batterId: 1,
        nonStrikerId: 2,
        bowlerId: 3,
        runsOffBat: 4,
      }),
    ).not.toThrow();

    expect(() =>
      validateEventPayload('football', 'stat_update', {
        team1Shots: 10,
        team1Possession: 60,
      }),
    ).not.toThrow();
  });

  it('rejects unknown event types', () => {
    expect(() =>
      validateEventPayload('cricket', 'goal', { side: 'team1', minute: 10 }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateEventPayload('football', 'delivery', { battingSide: 'team1' }),
    ).toThrow(BadRequestException);
  });

  it('rejects malformed payloads', () => {
    expect(() =>
      validateEventPayload('cricket', 'delivery', {
        battingSide: 'team1',
        batterId: 1,
        nonStrikerId: 2,
        bowlerId: 3,
        runsOffBat: 9,
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateEventPayload('football', 'stat_update', {
        team1Possession: 120,
      }),
    ).toThrow(BadRequestException);
  });
});
