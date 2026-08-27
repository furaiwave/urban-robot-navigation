import { Crosshair, MapPinned, Trash2, TriangleAlert } from 'lucide-react';

import { obstacleKindSchema, type NavigationState, type ObstacleId, type ObstacleKind } from '@contract';

import type { MapInteraction } from '@/components/MapView';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';

const OBSTACLE_LABEL = {
  roadworks: 'Дорожні роботи',
  crowd: 'Скупчення людей',
  vehicle: 'Припаркований транспорт',
  closure: 'Перекриття вулиці',
} as const satisfies Record<ObstacleKind, string>;

// `.options` схеми — готовий кортеж літералів, на відміну від Object.keys,
// який повернув би просто string[].
const OBSTACLE_KINDS = obstacleKindSchema.options;

type ObstaclePanelProps = {
  readonly state: NavigationState | null;
  readonly interaction: MapInteraction;
  readonly disabled: boolean;
  readonly onInteractionChange: (interaction: MapInteraction) => void;
  readonly onRemove: (id: ObstacleId) => void;
  readonly onClear: () => void;
};

export function ObstaclePanel({
  state,
  interaction,
  disabled,
  onInteractionChange,
  onRemove,
  onClear,
}: ObstaclePanelProps) {
  const obstacles = state?.obstacles ?? [];
  const placing = interaction.mode === 'obstacle';

  return (
    <Card className="w-full gap-3">
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Перешкоди</CardTitle>
        {obstacles.length > 0 && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onClear}>
            <Trash2 className="size-3.5" />
            Очистити
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        <Button
          variant={placing ? 'default' : 'outline'}
          className="w-full"
          onClick={() =>
            onInteractionChange(
              placing
                ? { mode: 'destination' }
                : { mode: 'obstacle', kind: 'roadworks', radiusM: 60 },
            )
          }
        >
          {placing ? <Crosshair className="size-4" /> : <MapPinned className="size-4" />}
          {placing ? 'Клікніть по карті' : 'Поставити перешкоду'}
        </Button>

        {/* Тип і радіус існують лише в режимі перешкоди — це гарантує union
            MapInteraction, тому звуження типу тут не потребує перевірок. */}
        {interaction.mode === 'obstacle' && (
          <div className="w-full space-y-3 rounded-md border bg-muted/30 p-3">
            <Select
              value={interaction.kind}
              onValueChange={(value) =>
                onInteractionChange({ ...interaction, kind: obstacleKindSchema.parse(value) })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OBSTACLE_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {OBSTACLE_LABEL[kind]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="w-full space-y-2">
              <span className="text-xs text-muted-foreground">
                Радіус · {interaction.radiusM} м
              </span>
              <Slider
                value={[interaction.radiusM]}
                min={20}
                max={200}
                step={10}
                className="w-full"
                onValueChange={([value]) => {
                  if (value !== undefined) onInteractionChange({ ...interaction, radiusM: value });
                }}
              />
            </div>
          </div>
        )}

        <Separator />

        {obstacles.length === 0 ? (
          <p className="text-xs text-muted-foreground">Перешкод немає</p>
        ) : (
          <ScrollArea className="h-40 w-full">
            <ul className="w-full space-y-2 pr-3">
              {obstacles.map((obstacle) => (
                <li
                  key={obstacle.id}
                  className="flex w-full items-center justify-between gap-2 rounded-md border p-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm">
                      <TriangleAlert className="size-3.5 shrink-0 text-amber-400" />
                      <span className="truncate">{OBSTACLE_LABEL[obstacle.kind]}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      r={Math.round(obstacle.radiusM)} м · перекрито ділянок:{' '}
                      {obstacle.blockedEdgeIds.length}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    onClick={() => onRemove(obstacle.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
