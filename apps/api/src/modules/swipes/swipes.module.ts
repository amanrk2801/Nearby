import { Body, Controller, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { swipeRequestSchema, swipeResponseSchema } from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SwipesService } from './swipes.service.js';

@ApiTags('swipes')
@Controller('swipes')
export class SwipesController {
  constructor(private readonly swipes: SwipesService) {}

  @Post()
  @ApiContract({
    summary: 'Like or pass someone from my deck',
    access: 'active',
    body: swipeRequestSchema,
    response: swipeResponseSchema,
  })
  async swipe(@CurrentAuth() auth: Auth, @Body() body: z.infer<typeof swipeRequestSchema>) {
    return { match: await this.swipes.swipe(auth.userId, body.targetId, body.direction) };
  }
}

@Module({
  imports: [DiscoveryModule, MatchesModule, NotificationsModule],
  controllers: [SwipesController],
  providers: [SwipesService],
})
export class SwipesModule {}
