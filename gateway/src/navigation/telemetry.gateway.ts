import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';

import { NavigationService } from './navigation.service';
import {
  ClientToServerEvents,
  NavigationState,
  ServerToClientEvents,
  TELEMETRY_NAMESPACE,
} from './navigation.contract';

const BROADCAST_INTERVAL_MS = 200;

type TelemetrySocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/**
 * Опитує сервіс навігації та транслює телеметрію всім підключеним операторам.
 * Опитування одне на весь gateway незалежно від кількості клієнтів.
 */
@WebSocketGateway({ namespace: TELEMETRY_NAMESPACE, cors: { origin: '*' } })
export class TelemetryGateway implements OnModuleInit, OnModuleDestroy, OnGatewayConnection {
  private readonly logger = new Logger(TelemetryGateway.name);
  private timer?: NodeJS.Timeout;
  private lastError = '';

  // Для gateway з неймспейсом Nest підставляє саме Namespace, а не Server —
  // звідси доступ до `sockets` як до Map підключених клієнтів.
  @WebSocketServer()
  private readonly server!: Namespace<ClientToServerEvents, ServerToClientEvents>;

  constructor(private readonly navigation: NavigationService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.poll();
    }, BROADCAST_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async handleConnection(client: TelemetrySocket): Promise<void> {
    // Новий клієнт отримує повний стан одразу, не чекаючи наступного тика.
    try {
      client.emit('state', await this.navigation.getState());
    } catch {
      client.emit('serviceError', { message: 'Сервіс навігації недоступний' });
    }
  }

  /** Миттєва розсилка після команди оператора — щоб UI не чекав опитування. */
  broadcast(state: NavigationState): void {
    this.server?.emit('state', state);
  }

  private async poll(): Promise<void> {
    // Опитувати сервіс, коли панель ніхто не відкрив, немає сенсу: gateway,
    // запущений раніше за Python-сервіс, просто тихо чекає.
    if (!this.server?.sockets.size) return;

    try {
      this.server.emit('state', await this.navigation.getState());
      this.lastError = '';
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      this.server.emit('serviceError', { message });
      // Лог пишемо один раз на серію однакових помилок, інакше при
      // вимкненому Python-сервісі консоль заллє п'ять записів на секунду.
      if (message !== this.lastError) {
        this.logger.warn(`Телеметрія недоступна: ${message}`);
        this.lastError = message;
      }
    }
  }
}
