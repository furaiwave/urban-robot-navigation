import type { EventLevel, NavigationState } from '@contract';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';

const LEVEL_COLOR = {
  info: 'text-slate-300 border-slate-600',
  warning: 'text-amber-300 border-amber-500/60',
  error: 'text-red-300 border-red-500/60',
} as const satisfies Record<EventLevel, string>;

export function EventLog({ state }: { readonly state: NavigationState | null }) {
  const events = state?.events ?? [];

  return (
    <Card className="w-full gap-3">
      <CardHeader>
        <CardTitle className="text-base">Журнал подій</CardTitle>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <p className="text-xs text-muted-foreground">Подій ще немає</p>
        ) : (
          <ScrollArea className="h-56 w-full">
            <ul className="w-full space-y-1.5 pr-3">
              {events.map((event) => (
                <li
                  key={event.id}
                  className={`w-full border-l-2 pl-2 text-xs ${LEVEL_COLOR[event.level]}`}
                >
                  <span className="mr-2 font-mono text-muted-foreground">
                    {new Date(event.ts * 1000).toLocaleTimeString('uk-UA')}
                  </span>
                  {event.message}
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
