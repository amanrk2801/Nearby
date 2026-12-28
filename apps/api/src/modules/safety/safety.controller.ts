import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  blockRequestSchema,
  blocksSchema,
  type ReportRequest,
  reportRequestSchema,
} from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { BlocksService } from './blocks.service.js';
import { ReportsService } from './reports.service.js';

type BlockRequest = z.infer<typeof blockRequestSchema>;

/** Open to every signed-in account: nobody loses these for having an unfinished profile. */
@ApiTags('safety')
@Controller()
export class SafetyController {
  constructor(
    private readonly blocks: BlocksService,
    private readonly reports: ReportsService,
  ) {}

  @Get('blocks')
  @ApiContract({ summary: 'People I blocked', access: 'signed-in', response: blocksSchema })
  async list(@CurrentAuth() auth: Auth) {
    return { items: await this.blocks.list(auth.userId) };
  }

  @Post('blocks')
  @ApiContract({
    summary: 'Block someone. Ends any match, and neither sees the other again',
    access: 'signed-in',
    status: 204,
    body: blockRequestSchema,
    response: null,
  })
  async block(@CurrentAuth() auth: Auth, @Body() body: BlockRequest) {
    await this.blocks.block(auth.userId, body.userId);
  }

  @Delete('blocks/:userId')
  @ApiContract({
    summary: 'Unblock someone',
    access: 'signed-in',
    status: 204,
    params: blockRequestSchema,
    response: null,
  })
  async unblock(@CurrentAuth() auth: Auth, @Param() params: BlockRequest) {
    await this.blocks.unblock(auth.userId, params.userId);
  }

  @Post('reports')
  @ApiContract({
    summary: 'Report someone from my deck or matches, and optionally block them',
    access: 'signed-in',
    status: 204,
    body: reportRequestSchema,
    response: null,
  })
  async report(@CurrentAuth() auth: Auth, @Body() body: ReportRequest) {
    await this.reports.report(auth.userId, body);
  }
}
