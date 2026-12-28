import { Controller, Delete, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { matchesSchema, matchProfileSchema, pageQuerySchema } from '@nearby/contracts';
import { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { MatchesService } from './matches.service.js';

const matchParams = z.object({ id: z.uuid() });
type MatchParams = z.infer<typeof matchParams>;

@ApiTags('matches')
@Controller('matches')
export class MatchesController {
  constructor(private readonly matches: MatchesService) {}

  @Get()
  @ApiContract({
    summary: 'My matches, latest activity first',
    access: 'active',
    query: pageQuerySchema,
    response: matchesSchema,
  })
  list(@CurrentAuth() auth: Auth, @Query() query: z.infer<typeof pageQuerySchema>) {
    return this.matches.list(auth.userId, query.cursor);
  }

  @Get(':id/profile')
  @ApiContract({
    summary: 'The profile of someone I matched with',
    access: 'active',
    params: matchParams,
    response: matchProfileSchema,
  })
  profile(@CurrentAuth() auth: Auth, @Param() params: MatchParams) {
    return this.matches.profile(auth.userId, params.id);
  }

  @Delete(':id')
  @ApiContract({
    summary: 'Unmatch. Closes the chat for both',
    access: 'active',
    status: 204,
    params: matchParams,
    response: null,
  })
  async unmatch(@CurrentAuth() auth: Auth, @Param() params: MatchParams) {
    await this.matches.unmatch(auth.userId, params.id);
  }
}
