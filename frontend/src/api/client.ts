import {
  cityMapSchema,
  commandResultSchema,
  navigationStateSchema,
  type CityMap,
  type Command,
  type CommandResult,
  type NavigationState,
  type ObstacleCreate,
  type ObstacleId,
} from '@contract';

/**
 * Мінімальний структурний тип схеми. Завдяки йому `request` виводить тип
 * відповіді з переданої схеми: `request(cityMapSchema, ...)` — це
 * `Promise<CityMap>`, і жодної ручної анотації не потрібно.
 */
type Parser<TValue> = { readonly parse: (input: unknown) => TValue };

export class ApiError extends Error {}

async function request<TValue>(
  schema: Parser<TValue>,
  path: string,
  init?: RequestInit,
): Promise<TValue> {
  const response = await fetch(path, init);
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(extractMessage(body) ?? `Помилка запиту (${response.status})`);
  }
  return schema.parse(body);
}

function extractMessage(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const { message } = body as { message: unknown };
    if (typeof message === 'string') return message;
  }
  return null;
}

const jsonInit = (method: 'POST' | 'DELETE', payload?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
});

export const api = {
  getMap: (): Promise<CityMap> => request(cityMapSchema, '/api/map'),

  getState: (): Promise<NavigationState> => request(navigationStateSchema, '/api/state'),

  sendCommand: (command: Command): Promise<CommandResult> =>
    request(commandResultSchema, '/api/command', jsonInit('POST', command)),

  addObstacle: (obstacle: ObstacleCreate): Promise<CommandResult> =>
    request(commandResultSchema, '/api/obstacles', jsonInit('POST', obstacle)),

  removeObstacle: (id: ObstacleId): Promise<CommandResult> =>
    request(commandResultSchema, `/api/obstacles/${id}`, jsonInit('DELETE')),

  clearObstacles: (): Promise<CommandResult> =>
    request(commandResultSchema, '/api/obstacles', jsonInit('DELETE')),
} as const;
