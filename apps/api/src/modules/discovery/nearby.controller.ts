import { Body, Controller, Delete, Get, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  deckRequestSchema,
  deckSchema,
  type NearbyMove,
  nearbyMoveSchema,
  nearbySessionSchema,
  type NearbyStart,
  nearbyStartSchema,
  nearbyStatusSchema,
} from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { DiscoveryService } from './discovery.service.js';
import { NearbyService } from './nearby.service.js';

@ApiTags('nearby')
@Controller('nearby')
export class NearbyController {
  constructor(
    private readonly nearby: NearbyService,
    private readonly discovery: DiscoveryService,
  ) {}

  @Get('session')
  @ApiContract({
    summary: 'Whether my Nearby Mode is on',
    access: 'active',
    response: nearbyStatusSchema,
  })
  async status(@CurrentAuth() auth: Auth) {
    return { session: await this.nearby.status(auth.userId) };
  }

  @Put('session')
  @ApiContract({
    summary: 'Switch Nearby Mode on, or change it',
    access: 'active',
    body: nearbyStartSchema,
    response: nearbySessionSchema,
  })
  start(@CurrentAuth() auth: Auth, @Body() body: NearbyStart) {
    return this.nearby.start(auth.userId, body);
  }

  @Patch('session/cell')
  @ApiContract({
    summary: 'I moved to another grid cell',
    access: 'active',
    status: 204,
    body: nearbyMoveSchema,
    response: null,
  })
  async move(@CurrentAuth() auth: Auth, @Body() body: NearbyMove) {
    await this.nearby.move(auth.userId, body);
  }

  @Delete('session')
  @ApiContract({
    summary: 'Switch Nearby Mode off',
    // Hiding is allowed whatever state the account is in.
    access: 'signed-in',
    status: 204,
    response: null,
  })
  async stop(@CurrentAuth() auth: Auth) {
    await this.nearby.stop(auth.userId);
  }

  @Post('deck')
  @ApiContract({
    summary: 'The next people to show. Remembers whom it served',
    access: 'active',
    body: deckRequestSchema,
    response: deckSchema,
  })
  async deck(@CurrentAuth() auth: Auth, @Body() body: z.infer<typeof deckRequestSchema>) {
    return { items: await this.discovery.deck(auth.userId, body.exclude) };
  }
}
