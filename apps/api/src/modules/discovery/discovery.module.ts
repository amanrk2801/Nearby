import { Module } from '@nestjs/common';
import { LocationModule } from '../location/location.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { UsersModule } from '../users/users.module.js';
import { DiscoveryService } from './discovery.service.js';
import { NearbyController } from './nearby.controller.js';
import { NearbyService } from './nearby.service.js';
import { ServedDeck } from './served-deck.js';

@Module({
  imports: [LocationModule, ProfilesModule, UsersModule],
  controllers: [NearbyController],
  providers: [NearbyService, DiscoveryService, ServedDeck],
  exports: [ServedDeck],
})
export class DiscoveryModule {}
