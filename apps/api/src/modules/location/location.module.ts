import { Module } from '@nestjs/common';
import { LocationService } from './location.service.js';
import { RiskService } from './risk.service.js';
import { ScanDetector } from './scan-detector.js';

@Module({
  providers: [LocationService, RiskService, ScanDetector],
  exports: [LocationService, RiskService, ScanDetector],
})
export class LocationModule {}
