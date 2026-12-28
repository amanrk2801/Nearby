import { Module } from '@nestjs/common';
import { LocationService } from './location.service.js';
import { RiskService } from './risk.service.js';

@Module({
  providers: [LocationService, RiskService],
  exports: [LocationService, RiskService],
})
export class LocationModule {}
