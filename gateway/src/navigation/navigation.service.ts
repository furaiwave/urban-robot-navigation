import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

import {
  CityMap,
  Command,
  CommandResult,
  NavigationState,
  ObstacleCreate,
  ObstacleId,
  cityMapSchema,
  commandResultSchema,
  navigationStateSchema,
} from './navigation.contract';

const NAV_SERVICE_URL = process.env['NAV_SERVICE_URL'] ?? 'http://127.0.0.1:8000';
const REQUEST_TIMEOUT_MS = 4000;

@Injectable()
export class NavigationService {
  /**
   * Єдина точка спілкування з Python-сервісом.
   *
   * Сервіс нічого не логує сам: його викликають і з контролера (де помилка
   * піде клієнту як HTTP-відповідь), і з опитувача телеметрії 5 разів на
   * секунду. Логування тут заливало б консоль повторами, тому весь опис
   * проблеми кладеться в повідомлення винятку, а вирішує, що з ним робити,
   * той, хто викликав.
   *
   * Тип повернення виводиться зі схеми (`z.infer<S>`), тому виклик
   * `request(cityMapSchema, '/map')` статично дає `Promise<CityMap>` —
   * жодних ручних анотацій і жодного `as`.
   */
  private async request<S extends z.ZodTypeAny>(
    schema: S,
    path: string,
    init?: RequestInit,
  ): Promise<z.infer<S>> {
    let response: Response;
    try {
      response = await fetch(`${NAV_SERVICE_URL}${path}`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        `Сервіс навігації недоступний (${NAV_SERVICE_URL})`,
      );
    }

    const body: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      const detail =
        body !== null && typeof body === 'object' && 'detail' in body
          ? String((body as { detail: unknown }).detail)
          : 'Помилка сервісу навігації';
      throw new HttpException(detail, response.status);
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      // Розбіжність контракту між сервісами — краще впасти явно, ніж віддати
      // фронтенду напівзаповнений об'єкт.
      const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
      throw new ServiceUnavailableException(
        `Відповідь ${path} не відповідає контракту (поля: ${fields})`,
      );
    }
    return parsed.data;
  }

  private json(method: 'POST' | 'DELETE', payload?: unknown): RequestInit {
    return {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    };
  }

  getMap(): Promise<CityMap> {
    return this.request(cityMapSchema, '/map');
  }

  getState(): Promise<NavigationState> {
    return this.request(navigationStateSchema, '/state');
  }

  sendCommand(command: Command): Promise<CommandResult> {
    return this.request(commandResultSchema, '/command', this.json('POST', command));
  }

  addObstacle(obstacle: ObstacleCreate): Promise<CommandResult> {
    return this.request(commandResultSchema, '/obstacles', this.json('POST', obstacle));
  }

  removeObstacle(id: ObstacleId): Promise<CommandResult> {
    return this.request(commandResultSchema, `/obstacles/${id}`, this.json('DELETE'));
  }

  clearObstacles(): Promise<CommandResult> {
    return this.request(commandResultSchema, '/obstacles', this.json('DELETE'));
  }
}
