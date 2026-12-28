import { Module } from '@nestjs/common';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { UsersModule } from '../users/users.module.js';
import { BlocksService } from './blocks.service.js';
import { ReportsService } from './reports.service.js';
import { SafetyController } from './safety.controller.js';

@Module({
  imports: [DiscoveryModule, MatchesModule, UsersModule],
  controllers: [SafetyController],
  providers: [BlocksService, ReportsService],
})
export class SafetyModule {}
