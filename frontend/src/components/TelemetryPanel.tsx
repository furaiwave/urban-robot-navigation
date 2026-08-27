import { Battery, Compass, Gauge, MapPin, Route as RouteIcon, Timer } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import type { NavigationState, RobotMode } from '@contract';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>['variant']>;

/**
 * `satisfies` перевіряє повноту таблиці: якщо в контракт додадуть новий режим
 * робота, компілятор вкаже саме на цей об'єкт, а не мовчки покаже порожній
 * бейдж у рантаймі.
 */
const MODE_VIEW = {
  idle: { label: 'Очікування', variant: 'secondary', dot: 'bg-slate-400' },
  moving: { label: 'У русі', variant: 'default', dot: 'bg-cyan-400 animate-pulse' },
  paused: { label: 'Пауза', variant: 'outline', dot: 'bg-amber-400' },
  blocked: { label: 'Заблоковано', variant: 'destructive', dot: 'bg-red-500 animate-pulse' },
  arrived: { label: 'Прибув', variant: 'default', dot: 'bg-green-400' },
} as const satisfies Record<RobotMode, { label: string; variant: BadgeVariant; dot: string }>;

export function TelemetryPanel({ state }: { readonly state: NavigationState | null }) {
  if (!state) {
    return (
      <Card className="w-full">
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Очікування телеметрії…
        </CardContent>
      </Card>
    );
  }

  const { telemetry, route } = state;
  const view = MODE_VIEW[telemetry.mode];

  return (
    <Card className="w-full gap-3">
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Телеметрія</CardTitle>
        <Badge variant={view.variant} className="gap-1.5">
          <span className={`size-1.5 rounded-full ${view.dot}`} />
          {view.label}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid w-full grid-cols-2 gap-3">
          <Metric icon={<Gauge className="size-3.5" />} label="Швидкість">
            {telemetry.speedMps.toFixed(2)} <Unit>м/с</Unit>
          </Metric>
          <Metric icon={<Battery className="size-3.5" />} label="Заряд">
            <span className={telemetry.batteryPct < 20 ? 'text-red-400' : undefined}>
              {telemetry.batteryPct.toFixed(1)}
            </span>{' '}
            <Unit>%</Unit>
          </Metric>
          <Metric icon={<Compass className="size-3.5" />} label="Курс">
            {Math.round(telemetry.headingDeg)}
            <Unit>°</Unit> <Unit>{cardinal(telemetry.headingDeg)}</Unit>
          </Metric>
          <Metric icon={<RouteIcon className="size-3.5" />} label="Пробіг">
            {(telemetry.odometerM / 1000).toFixed(2)} <Unit>км</Unit>
          </Metric>
        </div>

        <div className="rounded-md bg-muted/40 p-3 text-xs">
          <div className="flex items-start gap-2 text-muted-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0" />
            <span className="font-mono">
              {telemetry.position.lat.toFixed(5)}, {telemetry.position.lon.toFixed(5)}
            </span>
          </div>
        </div>

        {route ? (
          <div className="w-full space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">{route.destinationName}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {Math.round(telemetry.distanceRemainingM)} м
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-cyan-400 transition-[width] duration-200"
                style={{ width: `${telemetry.progressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="truncate">{route.streets.join(' → ')}</span>
              <span className="flex shrink-0 items-center gap-1">
                <Timer className="size-3" />
                {formatEta(telemetry.etaS)}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Маршрут не призначено</p>
        )}
      </CardContent>
    </Card>
  );
}

function Metric({
  icon,
  label,
  children,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="w-full rounded-md border bg-card/40 p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 font-mono text-lg tabular-nums">{children}</div>
    </div>
  );
}

const Unit = ({ children }: { readonly children: ReactNode }) => (
  <span className="text-xs text-muted-foreground">{children}</span>
);

function formatEta(seconds: number): string {
  if (seconds <= 0) return '—';
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} хв ${Math.round(seconds % 60)} с` : `${Math.round(seconds)} с`;
}

const CARDINALS = ['Пн', 'ПнС', 'С', 'ПдС', 'Пд', 'ПдЗ', 'З', 'ПнЗ'] as const;

function cardinal(headingDeg: number): string {
  const index = Math.round(((headingDeg % 360) + 360) % 360 / 45) % CARDINALS.length;
  return CARDINALS[index] ?? 'Пн';
}
