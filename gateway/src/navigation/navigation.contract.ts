/**
 * Контракт API між Python-сервісом навігації, gateway та панеллю оператора.
 *
 * Схеми zod є єдиним джерелом правди: типи TypeScript виводяться з них
 * через `z.infer`, а не пишуться вручну. Той самий файл імпортує фронтенд,
 * тому розбіжність типів між клієнтом і сервером неможлива за побудовою.
 *
 * Файл навмисно не залежить від NestJS — інакше його не можна було б
 * підключити до браузерного бандла.
 */
import { z } from 'zod';

/**
 * Брендовані ідентифікатори. `NodeId` і `ObstacleId` — обидва рядки в рантаймі,
 * але у типах вони несумісні, тож передати id перешкоди туди, де очікується
 * вузол графа, компілятор не дозволить.
 */
export const nodeIdSchema = z.string().min(1).brand<'NodeId'>();
export const edgeIdSchema = z.string().min(1).brand<'EdgeId'>();
export const obstacleIdSchema = z.string().min(1).brand<'ObstacleId'>();

export type NodeId = z.infer<typeof nodeIdSchema>;
export type EdgeId = z.infer<typeof edgeIdSchema>;
export type ObstacleId = z.infer<typeof obstacleIdSchema>;

export const robotModeSchema = z.enum(['idle', 'moving', 'paused', 'blocked', 'arrived']);
export const obstacleKindSchema = z.enum(['roadworks', 'crowd', 'vehicle', 'closure']);
export const eventLevelSchema = z.enum(['info', 'warning', 'error']);

export type RobotMode = z.infer<typeof robotModeSchema>;
export type ObstacleKind = z.infer<typeof obstacleKindSchema>;
export type EventLevel = z.infer<typeof eventLevelSchema>;

export const geoPointSchema = z.object({
  lat: z.number(),
  lon: z.number(),
});

export const mapNodeSchema = z.object({
  id: nodeIdSchema,
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
});

export const mapEdgeSchema = z.object({
  id: edgeIdSchema,
  a: nodeIdSchema,
  b: nodeIdSchema,
  street: z.string(),
  lengthM: z.number(),
});

export const cityMapSchema = z.object({
  nodes: z.array(mapNodeSchema).nonempty(),
  edges: z.array(mapEdgeSchema).nonempty(),
  baseNodeId: nodeIdSchema,
  center: geoPointSchema,
});

export const telemetrySchema = z.object({
  mode: robotModeSchema,
  position: geoPointSchema,
  headingDeg: z.number(),
  speedMps: z.number(),
  targetSpeedMps: z.number(),
  batteryPct: z.number(),
  odometerM: z.number(),
  distanceRemainingM: z.number(),
  etaS: z.number(),
  progressPct: z.number(),
});

export const routeSchema = z.object({
  destinationId: nodeIdSchema,
  destinationName: z.string(),
  nodeIds: z.array(nodeIdSchema),
  points: z.array(geoPointSchema),
  streets: z.array(z.string()),
  lengthM: z.number(),
});

export const obstacleSchema = z.object({
  id: obstacleIdSchema,
  kind: obstacleKindSchema,
  lat: z.number(),
  lon: z.number(),
  radiusM: z.number(),
  blockedEdgeIds: z.array(edgeIdSchema),
});

export const robotEventSchema = z.object({
  id: z.number(),
  ts: z.number(),
  level: eventLevelSchema,
  message: z.string(),
});

export const navigationStateSchema = z.object({
  telemetry: telemetrySchema,
  route: routeSchema.nullable(),
  obstacles: z.array(obstacleSchema),
  events: z.array(robotEventSchema),
});

export type GeoPoint = z.infer<typeof geoPointSchema>;
export type MapNode = z.infer<typeof mapNodeSchema>;
export type MapEdge = z.infer<typeof mapEdgeSchema>;
export type CityMap = z.infer<typeof cityMapSchema>;
export type Telemetry = z.infer<typeof telemetrySchema>;
export type Route = z.infer<typeof routeSchema>;
export type Obstacle = z.infer<typeof obstacleSchema>;
export type RobotEvent = z.infer<typeof robotEventSchema>;
export type NavigationState = z.infer<typeof navigationStateSchema>;

/**
 * Команди — дискримінований union за полем `action`. Кожен варіант несе рівно
 * ті поля, які потрібні саме йому: `{ action: 'pause', destinationId }` не
 * скомпілюється, а `{ action: 'navigate' }` без destinationId не пройде
 * валідацію в рантаймі.
 */
export const commandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('navigate'), destinationId: nodeIdSchema }),
  z.object({
    action: z.literal('navigateToPoint'),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('stop') }),
  z.object({ action: z.literal('returnToBase') }),
  z.object({ action: z.literal('setSpeed'), targetSpeedMps: z.number().min(0.2).max(3) }),
]);

export type Command = z.infer<typeof commandSchema>;
export type CommandAction = Command['action'];

/**
 * Витягує варіант команди за її дією. Використовується у типізації
 * обробників на фронтенді: `CommandOf<'setSpeed'>` дає рівно один варіант.
 */
export type CommandOf<A extends CommandAction> = Extract<Command, { action: A }>;

/** Дії без додаткових полів — для кнопок, які не потребують аргументів. */
export type SimpleCommandAction = {
  [A in CommandAction]: CommandOf<A> extends { action: A } ? (keyof CommandOf<A> extends 'action' ? A : never) : never;
}[CommandAction];

export const obstacleCreateSchema = z.object({
  kind: obstacleKindSchema,
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  radiusM: z.number().min(5).max(300).default(45),
});

export type ObstacleCreate = z.input<typeof obstacleCreateSchema>;

export const commandResultSchema = z.object({
  accepted: z.boolean(),
  message: z.string(),
  state: navigationStateSchema,
});

export type CommandResult = z.infer<typeof commandResultSchema>;

/** Канал і події Socket.IO. Клієнт типізує сокет цим інтерфейсом. */
export const TELEMETRY_NAMESPACE = '/telemetry' as const;

export interface ServerToClientEvents {
  state: (state: NavigationState) => void;
  serviceError: (payload: { readonly message: string }) => void;
}

export interface ClientToServerEvents {
  // Команди йдуть через REST, сокет працює лише на передачу телеметрії.
}
