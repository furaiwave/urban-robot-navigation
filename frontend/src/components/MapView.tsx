import { useMemo, useState } from 'react';
import L from 'leaflet';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  Tooltip,
  useMapEvents,
} from 'react-leaflet';

import type { CityMap, GeoPoint, NavigationState, ObstacleKind } from '@contract';

/**
 * Режим кліку по карті. Union, а не пара булевих прапорців: у режимі
 * перешкоди обов'язково відомі її тип і радіус, у режимі цілі цих полів
 * не існує взагалі — передати їх помилково неможливо.
 */
export type MapInteraction =
  | { readonly mode: 'destination' }
  | { readonly mode: 'obstacle'; readonly kind: ObstacleKind; readonly radiusM: number };

type MapViewProps = {
  readonly city: CityMap;
  readonly state: NavigationState | null;
  readonly interaction: MapInteraction;
  readonly onMapClick: (point: GeoPoint) => void;
  readonly onNodeClick: (nodeId: CityMap['nodes'][number]['id']) => void;
};

const OBSTACLE_COLOR = {
  roadworks: '#f59e0b',
  crowd: '#a855f7',
  vehicle: '#38bdf8',
  closure: '#ef4444',
} as const satisfies Record<ObstacleKind, string>;

/** Leaflet очікує кортеж [широта, довгота]; анотація повернення дає
 *  потрібний тип без as-приведення на кожному виклику. */
const toLatLng = (point: { lat: number; lon: number }): [number, number] => [point.lat, point.lon];

export function MapView({ city, state, interaction, onMapClick, onNodeClick }: MapViewProps) {
  const bounds = useMemo(
    () => L.latLngBounds(city.nodes.map(toLatLng)).pad(0.12),
    [city.nodes],
  );

  const blockedEdgeIds = useMemo(
    () => new Set(state?.obstacles.flatMap((obstacle) => obstacle.blockedEdgeIds) ?? []),
    [state?.obstacles],
  );

  const nodeById = useMemo(
    () => new Map(city.nodes.map((node) => [node.id, node])),
    [city.nodes],
  );

  const robot = state?.telemetry.position;
  const routePoints = state?.route?.points.map(toLatLng) ?? [];

  return (
    <MapContainer
      bounds={bounds}
      className="h-full w-full"
      zoomControl
      attributionControl
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        maxZoom={19}
      />

      <ClickCatcher onClick={onMapClick} />

      {/* Дорожня мережа: перекриті ділянки підсвічені червоним */}
      {city.edges.map((edge) => {
        const a = nodeById.get(edge.a);
        const b = nodeById.get(edge.b);
        if (!a || !b) return null;
        const blocked = blockedEdgeIds.has(edge.id);
        return (
          <Polyline
            key={edge.id}
            positions={[
              [a.lat, a.lon],
              [b.lat, b.lon],
            ]}
            pathOptions={{
              color: blocked ? '#ef4444' : '#94a3b8',
              weight: blocked ? 6 : 4,
              opacity: blocked ? 0.85 : 0.35,
            }}
          >
            <Tooltip sticky>
              {edge.street} · {Math.round(edge.lengthM)} м{blocked ? ' · перекрито' : ''}
            </Tooltip>
          </Polyline>
        );
      })}

      {/* Активний маршрут */}
      {routePoints.length > 1 && (
        <Polyline
          positions={routePoints}
          pathOptions={{ color: '#22d3ee', weight: 6, opacity: 0.95 }}
        />
      )}

      {/* Перехрестя — клік призначає ціль */}
      {city.nodes.map((node) => {
        const isDestination = state?.route?.destinationId === node.id;
        const isBase = city.baseNodeId === node.id;
        return (
          <CircleMarker
            key={node.id}
            center={[node.lat, node.lon]}
            radius={isDestination ? 9 : 6}
            pathOptions={{
              color: isDestination ? '#22d3ee' : isBase ? '#4ade80' : '#e2e8f0',
              fillColor: isDestination ? '#22d3ee' : isBase ? '#4ade80' : '#1e293b',
              fillOpacity: 0.9,
              weight: 2,
            }}
            eventHandlers={{
              click: (event) => {
                // Інакше клік по вузлу спрацює ще раз як клік по карті.
                L.DomEvent.stopPropagation(event);
                onNodeClick(node.id);
              },
            }}
          >
            <Tooltip direction="top">
              {node.name}
              {isBase ? ' · база' : ''}
            </Tooltip>
          </CircleMarker>
        );
      })}

      {/* Перешкоди — коло реального радіуса в метрах */}
      {state?.obstacles.map((obstacle) => (
        <Circle
          key={obstacle.id}
          center={[obstacle.lat, obstacle.lon]}
          radius={obstacle.radiusM}
          pathOptions={{
            color: OBSTACLE_COLOR[obstacle.kind],
            fillColor: OBSTACLE_COLOR[obstacle.kind],
            fillOpacity: 0.2,
            weight: 2,
          }}
        >
          <Tooltip direction="top">
            {obstacle.id} · радіус {Math.round(obstacle.radiusM)} м
          </Tooltip>
        </Circle>
      ))}

      {/* Прев'ю радіуса перешкоди, яку оператор збирається поставити */}
      {interaction.mode === 'obstacle' && (
        <RadiusHint radiusM={interaction.radiusM} color={OBSTACLE_COLOR[interaction.kind]} />
      )}

      {robot && (
        <Marker
          position={[robot.lat, robot.lon]}
          icon={robotIcon(state.telemetry.headingDeg, state.telemetry.mode === 'moving')}
          zIndexOffset={1000}
        >
          <Tooltip direction="top" offset={[0, -14]}>
            Робот · {state.telemetry.speedMps.toFixed(1)} м/с
          </Tooltip>
        </Marker>
      )}
    </MapContainer>
  );
}

function ClickCatcher({ onClick }: { readonly onClick: (point: GeoPoint) => void }) {
  useMapEvents({
    click: (event) => onClick({ lat: event.latlng.lat, lon: event.latlng.lng }),
  });
  return null;
}

/** Показує майбутній радіус перешкоди під курсором. */
function RadiusHint({ radiusM, color }: { readonly radiusM: number; readonly color: string }) {
  const [center, setCenter] = useState<[number, number] | null>(null);
  useMapEvents({
    mousemove: (event) => setCenter([event.latlng.lat, event.latlng.lng]),
    mouseout: () => setCenter(null),
  });
  if (!center) return null;
  return (
    <Circle
      center={center}
      radius={radiusM}
      pathOptions={{ color, fillColor: color, fillOpacity: 0.08, weight: 1, dashArray: '4 4' }}
      interactive={false}
    />
  );
}

// Іконка робота: стрілка, повернута за курсом руху.
function robotIcon(headingDeg: number, moving: boolean): L.DivIcon {
  const fill = moving ? '#22d3ee' : '#f8fafc';
  return L.divIcon({
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `
      <div style="transform: rotate(${headingDeg}deg); width:30px; height:30px;">
        <svg viewBox="0 0 30 30" width="30" height="30">
          <circle cx="15" cy="15" r="13" fill="rgba(15,23,42,0.85)" stroke="${fill}" stroke-width="2"/>
          <path d="M15 5 L21 22 L15 18 L9 22 Z" fill="${fill}"/>
        </svg>
      </div>`,
  });
}
