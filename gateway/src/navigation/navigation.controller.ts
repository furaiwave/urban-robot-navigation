import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';

import { NavigationService } from './navigation.service';
import { TelemetryGateway } from './telemetry.gateway';
import { ZodValidationPipe } from './zod-validation.pipe';
import {
  CityMap,
  Command,
  CommandResult,
  NavigationState,
  ObstacleCreate,
  ObstacleId,
  commandSchema,
  obstacleCreateSchema,
  obstacleIdSchema,
} from './navigation.contract';

@Controller('api')
export class NavigationController {
  constructor(
    private readonly navigation: NavigationService,
    private readonly telemetry: TelemetryGateway,
  ) {}

  @Get('map')
  getMap(): Promise<CityMap> {
    return this.navigation.getMap();
  }

  @Get('state')
  getState(): Promise<NavigationState> {
    return this.navigation.getState();
  }

  @Post('command')
  async command(
    @Body(new ZodValidationPipe(commandSchema)) command: Command,
  ): Promise<CommandResult> {
    return this.pushToOperators(await this.navigation.sendCommand(command));
  }

  @Post('obstacles')
  async addObstacle(
    @Body(new ZodValidationPipe(obstacleCreateSchema)) obstacle: ObstacleCreate,
  ): Promise<CommandResult> {
    return this.pushToOperators(await this.navigation.addObstacle(obstacle));
  }

  @Delete('obstacles/:id')
  async removeObstacle(
    @Param('id', new ZodValidationPipe(obstacleIdSchema)) id: ObstacleId,
  ): Promise<CommandResult> {
    return this.pushToOperators(await this.navigation.removeObstacle(id));
  }

  @Delete('obstacles')
  async clearObstacles(): Promise<CommandResult> {
    return this.pushToOperators(await this.navigation.clearObstacles());
  }

  /** Сервіс навігації повертає новий стан разом із результатом команди —
   *  одразу віддаємо його всім операторам, щоб карти не розходилися. */
  private pushToOperators(result: CommandResult): CommandResult {
    this.telemetry.broadcast(result.state);
    return result;
  }
}
