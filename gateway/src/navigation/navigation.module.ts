import { Module } from '@nestjs/common';

import { NavigationController } from './navigation.controller';
import { NavigationService } from './navigation.service';
import { TelemetryGateway } from './telemetry.gateway';

@Module({
  controllers: [NavigationController],
  providers: [NavigationService, TelemetryGateway],
})
export class NavigationModule {}
