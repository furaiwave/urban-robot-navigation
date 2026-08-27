import { useCallback, useEffect, useMemo, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

import {
  TELEMETRY_NAMESPACE,
  type CityMap,
  type ClientToServerEvents,
  type Command,
  type NavigationState,
  type ObstacleCreate,
  type ObstacleId,
  type ServerToClientEvents,
} from '@contract';

import { api } from '@/api/client';

export type ConnectionStatus = 'connecting' | 'online' | 'offline';

export type Notice = { readonly level: 'info' | 'error'; readonly text: string };

/** Сокет типізований контрактом: `socket.on('state', ...)` знає, що приходить
 *  саме NavigationState, а неіснуючу подію компілятор не пропустить. */
type TelemetrySocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function useNavigation() {
  const [city, setCity] = useState<CityMap | null>(null);
  const [state, setState] = useState<NavigationState | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getMap()
      .then((loaded) => {
        if (!cancelled) setCity(loaded);
      })
      .catch((error: unknown) => {
        if (!cancelled) setNotice({ level: 'error', text: describe(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const socket: TelemetrySocket = io(TELEMETRY_NAMESPACE, { transports: ['websocket'] });

    socket.on('connect', () => setStatus('online'));
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', () => setStatus('offline'));
    socket.on('state', setState);
    socket.on('serviceError', ({ message }) => setNotice({ level: 'error', text: message }));

    return () => {
      socket.close();
    };
  }, []);

  /** Кожна мутація повертає свіжий стан — застосовуємо його одразу,
   *  не чекаючи наступної розсилки телеметрії. */
  const run = useCallback(async (action: () => Promise<{ accepted: boolean; message: string; state: NavigationState }>) => {
    setPending(true);
    try {
      const result = await action();
      setState(result.state);
      setNotice({ level: result.accepted ? 'info' : 'error', text: result.message });
    } catch (error: unknown) {
      setNotice({ level: 'error', text: describe(error) });
    } finally {
      setPending(false);
    }
  }, []);

  const actions = useMemo(
    () => ({
      send: (command: Command) => run(() => api.sendCommand(command)),
      addObstacle: (obstacle: ObstacleCreate) => run(() => api.addObstacle(obstacle)),
      removeObstacle: (id: ObstacleId) => run(() => api.removeObstacle(id)),
      clearObstacles: () => run(() => api.clearObstacles()),
    }),
    [run],
  );

  return { city, state, status, notice, pending, ...actions } as const;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Невідома помилка';
}
