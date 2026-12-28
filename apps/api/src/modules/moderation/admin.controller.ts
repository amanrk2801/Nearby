import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AccountAction,
  accountActionSchema,
  adminAccountSchema,
  adminIdSchema,
  flaggedSchema,
  photoDecisionSchema,
  photoQueueSchema,
  type ReportDecision,
  reportDecisionSchema,
  reportDetailSchema,
  reportQueueQuerySchema,
  reportQueueSchema,
  staffMeSchema,
} from '@nearby/contracts';
import type { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { ApiContract } from '../../common/http/contract.js';
import { CurrentStaff } from '../auth/auth.guard.js';
import type { Staff } from '../auth/staff-auth.service.js';
import { PhotoReviewService } from '../media/photo-review.service.js';
import { ModerationService } from './moderation.service.js';

type Id = z.infer<typeof adminIdSchema>;

@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly review: PhotoReviewService,
  ) {}

  @Get('me')
  @ApiContract({ summary: 'Who I am', access: 'staff', response: staffMeSchema })
  me(@CurrentStaff() staff: Staff) {
    return staff;
  }

  @Get('reports')
  @ApiContract({
    summary: 'Reports to decide',
    access: 'staff',
    query: reportQueueQuerySchema,
    response: reportQueueSchema,
  })
  reports(@Query() { skip }: z.infer<typeof reportQueueQuerySchema>) {
    return this.moderation.queue(skip);
  }

  @Get('reports/:id')
  @ApiContract({
    summary: 'A report with its evidence. Opening it is recorded',
    access: 'staff',
    params: adminIdSchema,
    response: reportDetailSchema,
  })
  report(@CurrentStaff() staff: Staff, @Param() { id }: Id) {
    return this.moderation.open(staff, id);
  }

  @Post('reports/:id/decision')
  @ApiContract({
    summary: 'Decide a report',
    access: 'staff',
    status: 204,
    params: adminIdSchema,
    body: reportDecisionSchema,
    response: null,
  })
  async decide(@CurrentStaff() staff: Staff, @Param() { id }: Id, @Body() body: ReportDecision) {
    await this.moderation.decide(staff, id, body);
  }

  @Get('accounts/flagged')
  @ApiContract({
    summary: 'Accounts that automatic checks noticed',
    access: 'staff',
    response: flaggedSchema,
  })
  flagged() {
    return this.moderation.flagged();
  }

  @Get('accounts/:id')
  @ApiContract({
    summary: 'An account. Opening it is recorded',
    access: 'staff',
    params: adminIdSchema,
    response: adminAccountSchema,
  })
  account(@CurrentStaff() staff: Staff, @Param() { id }: Id) {
    return this.moderation.viewAccount(staff, id);
  }

  @Post('accounts/:id/actions')
  @ApiContract({
    summary: 'Act on an account without a report',
    access: 'staff',
    status: 204,
    params: adminIdSchema,
    body: accountActionSchema,
    response: null,
  })
  async act(@CurrentStaff() staff: Staff, @Param() { id }: Id, @Body() body: AccountAction) {
    await this.moderation.act(staff, id, body);
  }

  @Get('photos')
  @ApiContract({ summary: 'Photos to check', access: 'staff', response: photoQueueSchema })
  photos() {
    return this.moderation.photos();
  }

  @Post('photos/:id/decision')
  @ApiContract({
    summary: 'Approve or reject a photo. Rejecting also takes down one that was approved',
    access: 'staff',
    status: 204,
    params: adminIdSchema,
    body: photoDecisionSchema,
    response: null,
  })
  async photo(
    @CurrentStaff() staff: Staff,
    @Param() { id }: Id,
    @Body() { decision }: z.infer<typeof photoDecisionSchema>,
  ) {
    if (!(await this.review.decide(id, decision, staff.id))) {
      throw new AppError('CONFLICT', 'This photo is gone or already decided');
    }
  }
}
