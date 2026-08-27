import { useState } from 'react';
import { Bot, Wifi, WifiOff } from 'lucide-react';

import type { GeoPoint, NodeId } from '@contract';

import { ControlPanel } from '@/components/ControlPanel';
import { EventLog } from '@/components/EventLog';
import { MapView, type MapInteraction } from '@/components/MapView';
import { ObstaclePanel } from '@/components/ObstaclePanel';
import { TelemetryPanel } from '@/components/TelemetryPanel';
import { Badge } from '@/components/ui/badge';
import { useNavigation } from '@/hooks/useNavigation';

export default function App() {
  const { city, state, status, notice, pending, send, addObstacle, removeObstacle, clearObstacles } =
    useNavigation();
  const [interaction, setInteraction] = useState<MapInteraction>({ mode: 'destination' });

  /** Клік по карті означає різне залежно від режиму — розгалуження по
   *  дискримінанту, тож недосяжних гілок тут бути не може. */
  const handleMapClick = (point: GeoPoint) => {
    if (interaction.mode === 'obstacle') {
      void addObstacle({
        kind: interaction.kind,
        lat: point.lat,
        lon: point.lon,
        radiusM: interaction.radiusM,
      });
      return;
    }
    void send({ action: 'navigateToPoint', lat: point.lat, lon: point.lon });
  };

  const handleNodeClick = (nodeId: NodeId) => {
    if (interaction.mode === 'destination') void send({ action: 'navigate', destinationId: nodeId });
  };

  return (
    <div className="flex h-dvh w-full flex-col bg-background text-foreground">
      <header className="flex w-full shrink-0 items-center justify-between gap-4 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="size-5 text-cyan-400" />
          <div>
            <h1 className="text-sm font-semibold leading-tight">
              Навігація та керування рухом мобільного робота
            </h1>
            <p className="text-xs text-muted-foreground">Панель оператора · центр Києва</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {notice && (
            <span
              className={`hidden max-w-md truncate text-xs sm:block ${
                notice.level === 'error' ? 'text-red-400' : 'text-muted-foreground'
              }`}
            >
              {notice.text}
            </span>
          )}
          <Badge variant={status === 'online' ? 'secondary' : 'destructive'} className="gap-1.5">
            {status === 'online' ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
            {status === 'online' ? 'Онлайн' : status === 'connecting' ? "З'єднання…" : 'Офлайн'}
          </Badge>
        </div>
      </header>

      <main className="grid min-h-0 w-full flex-1 grid-cols-1 lg:grid-cols-[1fr_380px]">
        <section className="relative min-h-[50vh] w-full lg:min-h-0">
          {city ? (
            <MapView
              city={city}
              state={state}
              interaction={interaction}
              onMapClick={handleMapClick}
              onNodeClick={handleNodeClick}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
              Завантаження карти…
            </div>
          )}
        </section>

        <aside className="w-full space-y-3 overflow-y-auto border-t p-3 lg:border-l lg:border-t-0">
          <TelemetryPanel state={state} />
          {city && (
            <ControlPanel city={city} state={state} disabled={pending} onCommand={send} />
          )}
          <ObstaclePanel
            state={state}
            interaction={interaction}
            disabled={pending}
            onInteractionChange={setInteraction}
            onRemove={removeObstacle}
            onClear={clearObstacles}
          />
          <EventLog state={state} />
        </aside>
      </main>
    </div>
  );
}
