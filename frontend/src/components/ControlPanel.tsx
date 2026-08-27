import { Home, Pause, Play, Square } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import { nodeIdSchema, type CityMap, type Command, type NavigationState, type SimpleCommandAction } from '@contract';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';

type ControlPanelProps = {
  readonly city: CityMap;
  readonly state: NavigationState | null;
  readonly disabled: boolean;
  readonly onCommand: (command: Command) => void;
};

/**
 * Кнопки без аргументів. `SimpleCommandAction` з контракту відсіює дії, яким
 * потрібні додаткові поля, тому додати сюди `navigate` (де обов'язковий
 * destinationId) компілятор не дозволить.
 */
const SIMPLE_BUTTONS = [
  { action: 'pause', label: 'Пауза', icon: Pause, variant: 'secondary' },
  { action: 'resume', label: 'Продовжити', icon: Play, variant: 'default' },
  { action: 'stop', label: 'Стоп', icon: Square, variant: 'destructive' },
  { action: 'returnToBase', label: 'На базу', icon: Home, variant: 'outline' },
] as const satisfies readonly {
  action: SimpleCommandAction;
  label: string;
  icon: typeof Pause;
  variant: NonNullable<ComponentProps<typeof Button>['variant']>;
}[];

export function ControlPanel({ city, state, disabled, onCommand }: ControlPanelProps) {
  const destinationId = state?.route?.destinationId;
  const targetSpeed = state?.telemetry.targetSpeedMps ?? 1.4;

  return (
    <Card className="w-full gap-3">
      <CardHeader>
        <CardTitle className="text-base">Керування</CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        <Field label="Точка призначення">
          <Select
            value={destinationId ?? ''}
            disabled={disabled}
            onValueChange={(value) =>
              // Розбір схемою, а не приведення: рядок із Radix стає
              // брендованим NodeId лише після перевірки.
              onCommand({ action: 'navigate', destinationId: nodeIdSchema.parse(value) })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Оберіть перехрестя" />
            </SelectTrigger>
            <SelectContent>
              {city.nodes.map((node) => (
                <SelectItem key={node.id} value={node.id}>
                  {node.name}
                  {node.id === city.baseNodeId ? ' · база' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <div className="grid w-full grid-cols-2 gap-2">
          {SIMPLE_BUTTONS.map(({ action, label, icon: Icon, variant }) => (
            <Button
              key={action}
              variant={variant}
              disabled={disabled}
              className="w-full"
              onClick={() => onCommand({ action })}
            >
              <Icon className="size-4" />
              {label}
            </Button>
          ))}
        </div>

        <Separator />

        <Field label={`Крейсерська швидкість · ${targetSpeed.toFixed(1)} м/с`}>
          <Slider
            value={[targetSpeed]}
            min={0.2}
            max={3}
            step={0.1}
            disabled={disabled}
            className="w-full"
            onValueChange={([value]) => {
              if (value !== undefined) onCommand({ action: 'setSpeed', targetSpeedMps: value });
            }}
          />
        </Field>
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="w-full space-y-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
