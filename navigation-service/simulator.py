"""Симулятор руху робота: кінематика, розряд батареї, реакція на перешкоди."""

from __future__ import annotations

import itertools
import math
import time
from collections import deque
from dataclasses import dataclass, field

from city_map import BASE_NODE_ID, CityMap
from geo import bearing_deg, distance_point_to_segment_m, haversine_m, lerp_point
from models import EventLevel, ObstacleKind, RobotMode
from planner import Route, plan_route

TICK_S = 0.1
ACCEL_MPS2 = 0.6
DECEL_MPS2 = 0.8
DEFAULT_SPEED_MPS = 1.4
BATTERY_PER_METER = 0.0035  # ~3.5 % на кілометр
BATTERY_IDLE_PER_S = 0.0008
MERGE_POINTS_M = 1.0

_OBSTACLE_LABEL: dict[ObstacleKind, str] = {
    "roadworks": "дорожні роботи",
    "crowd": "скупчення людей",
    "vehicle": "припаркований транспорт",
    "closure": "перекриття",
}


@dataclass(slots=True)
class Obstacle:
    id: str
    kind: ObstacleKind
    lat: float
    lon: float
    radius_m: float


@dataclass(slots=True)
class Event:
    id: int
    ts: float
    level: EventLevel
    message: str


@dataclass(slots=True)
class _ActiveRoute:
    """Маршрут, розгорнутий у ламану, по якій рухається робот.

    `node_ids[i]` — вузол графа, що відповідає точці `points[i]`, або None
    для стартової точки, доданої з поточного положення робота.
    """

    destination_id: str
    points: list[tuple[float, float]]
    node_ids: list[str | None]
    streets: list[str]
    segment_lengths: list[float] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.segment_lengths = [
            haversine_m(*self.points[i], *self.points[i + 1])
            for i in range(len(self.points) - 1)
        ]

    @property
    def total_m(self) -> float:
        return sum(self.segment_lengths)


class RobotSimulator:
    def __init__(self, city: CityMap) -> None:
        self.city = city
        base = city.node(BASE_NODE_ID)

        self.lat = base.lat
        self.lon = base.lon
        self.heading_deg = 0.0
        self.speed_mps = 0.0
        self.target_speed_mps = DEFAULT_SPEED_MPS
        self.battery_pct = 92.0
        self.odometer_m = 0.0
        self.mode: RobotMode = "idle"

        self.route: _ActiveRoute | None = None
        self.segment = 0
        self.segment_offset_m = 0.0

        self.obstacles: dict[str, Obstacle] = {}
        self.events: deque[Event] = deque(maxlen=40)

        self._obstacle_ids = itertools.count(1)
        self._event_ids = itertools.count(1)
        self._log("info", f"Робот на базі: {base.name}")

    # --- Стан ------------------------------------------------------------

    def _log(self, level: EventLevel, message: str) -> None:
        self.events.appendleft(Event(next(self._event_ids), time.time(), level, message))

    def blocked_edge_ids(self) -> frozenset[str]:
        """Ребра графа, які перекриті хоча б однією перешкодою."""
        blocked: set[str] = set()
        for obstacle in self.obstacles.values():
            for edge in self.city.edges.values():
                a, b = self.city.node(edge.a), self.city.node(edge.b)
                distance = distance_point_to_segment_m(
                    obstacle.lat, obstacle.lon, a.lat, a.lon, b.lat, b.lon
                )
                if distance <= obstacle.radius_m:
                    blocked.add(edge.id)
        return frozenset(blocked)

    def distance_remaining_m(self) -> float:
        if self.route is None or self.segment >= len(self.route.segment_lengths):
            return 0.0
        head = self.route.segment_lengths[self.segment] - self.segment_offset_m
        return head + sum(self.route.segment_lengths[self.segment + 1 :])

    # --- Команди ---------------------------------------------------------

    def navigate(self, destination_id: str) -> tuple[bool, str]:
        if destination_id not in self.city.nodes:
            return False, f"Невідома точка призначення: {destination_id}"

        anchor = self.city.nearest_node(self.lat, self.lon).id
        route = plan_route(self.city, anchor, destination_id, self.blocked_edge_ids())
        if route is None:
            self.mode = "blocked"
            self._log("error", "Маршрут не існує: усі проїзди перекриті")
            return False, "Маршрут не знайдено"

        self._apply_route(route, destination_id)
        self.mode = "moving"
        name = self.city.node(destination_id).name
        self._log("info", f"Маршрут прокладено до «{name}»: {route.length_m:.0f} м")
        return True, f"Рухаюсь до «{name}»"

    def navigate_to_point(self, lat: float, lon: float) -> tuple[bool, str]:
        return self.navigate(self.city.nearest_node(lat, lon).id)

    def pause(self) -> tuple[bool, str]:
        if self.mode != "moving":
            return False, "Робот не рухається"
        self.mode = "paused"
        self._log("warning", "Рух призупинено оператором")
        return True, "Рух призупинено"

    def resume(self) -> tuple[bool, str]:
        if self.route is None:
            return False, "Активного маршруту немає"
        if self.mode == "moving":
            return False, "Робот уже рухається"
        if self._route_is_obstructed():
            return self._replan("Відновлення руху")
        self.mode = "moving"
        self._log("info", "Рух відновлено")
        return True, "Рух відновлено"

    def stop(self) -> tuple[bool, str]:
        self.route = None
        self.segment = 0
        self.segment_offset_m = 0.0
        self.speed_mps = 0.0
        self.mode = "idle"
        self._log("warning", "Маршрут скасовано, робот зупинений")
        return True, "Робот зупинений"

    def return_to_base(self) -> tuple[bool, str]:
        return self.navigate(BASE_NODE_ID)

    def set_speed(self, target: float) -> tuple[bool, str]:
        self.target_speed_mps = target
        self._log("info", f"Крейсерську швидкість змінено на {target:.1f} м/с")
        return True, f"Швидкість: {target:.1f} м/с"

    def add_obstacle(
        self, kind: ObstacleKind, lat: float, lon: float, radius_m: float
    ) -> Obstacle:
        obstacle = Obstacle(f"obs-{next(self._obstacle_ids)}", kind, lat, lon, radius_m)
        self.obstacles[obstacle.id] = obstacle
        self._log("warning", f"Виявлено перешкоду: {_OBSTACLE_LABEL[kind]} (r={radius_m:.0f} м)")
        self._react_to_obstacles()
        return obstacle

    def remove_obstacle(self, obstacle_id: str) -> bool:
        if self.obstacles.pop(obstacle_id, None) is None:
            return False
        self._log("info", "Перешкоду знято")
        # Прибрана перешкода може відкрити коротший шлях — перерахувати маршрут.
        if self.route is not None and self.mode in ("moving", "blocked", "paused"):
            self._replan("Перешкоду знято")
        return True

    def clear_obstacles(self) -> None:
        if not self.obstacles:
            return
        self.obstacles.clear()
        self._log("info", "Усі перешкоди знято")
        if self.route is not None and self.mode in ("moving", "blocked", "paused"):
            self._replan("Перешкоди знято")

    # --- Маршрут ---------------------------------------------------------

    def _apply_route(self, route: Route, destination_id: str) -> None:
        """Маршрут графа + поточне положення робота → ламана для руху."""
        points: list[tuple[float, float]] = [(self.lat, self.lon)]
        node_ids: list[str | None] = [None]

        for node_id, point in zip(route.node_ids, route.points):
            # Якщо робот стоїть майже у вузлі, не створюємо вироджений відрізок.
            if haversine_m(*points[-1], *point) < MERGE_POINTS_M:
                points[-1] = point
                node_ids[-1] = node_id
                continue
            points.append(point)
            node_ids.append(node_id)

        self.route = _ActiveRoute(
            destination_id=destination_id,
            points=points,
            node_ids=node_ids,
            streets=list(route.streets),
        )
        self.segment = 0
        self.segment_offset_m = 0.0

    def _segment_is_obstructed(self, index: int) -> bool:
        assert self.route is not None
        a, b = self.route.points[index], self.route.points[index + 1]
        return any(
            distance_point_to_segment_m(o.lat, o.lon, *a, *b) <= o.radius_m
            for o in self.obstacles.values()
        )

    def _route_is_obstructed(self) -> bool:
        if self.route is None:
            return False
        return any(
            self._segment_is_obstructed(i)
            for i in range(self.segment, len(self.route.segment_lengths))
        )

    def _react_to_obstacles(self) -> None:
        if self.route is None or self.mode not in ("moving", "paused", "blocked"):
            return
        if self._route_is_obstructed():
            self._replan("Перешкода на маршруті")

    def _replan(self, reason: str) -> tuple[bool, str]:
        """Перепланування з найближчого вузла, до якого робот ще може дістатися.

        Спершу пробуємо вузол попереду (робот продовжує рух у тому ж напрямку),
        і лише якщо поточна ділянка перекрита — вузол позаду, тобто розворот.
        """
        if self.route is None:
            return False, "Активного маршруту немає"

        destination_id = self.route.destination_id
        blocked = self.blocked_edge_ids()

        anchors: list[str] = []
        current_segment_free = self.segment < len(
            self.route.segment_lengths
        ) and not self._segment_is_obstructed(self.segment)
        if current_segment_free:
            ahead = self._node_ahead()
            if ahead is not None:
                anchors.append(ahead)
        behind = self._node_behind()
        if behind is not None:
            anchors.append(behind)
        anchors.append(self.city.nearest_node(self.lat, self.lon).id)

        for anchor in anchors:
            route = plan_route(self.city, anchor, destination_id, blocked)
            if route is None:
                continue
            self._apply_route(route, destination_id)
            self.mode = "moving"
            self._log("info", f"{reason}: маршрут перебудовано ({route.length_m:.0f} м)")
            return True, "Маршрут перебудовано"

        self.mode = "blocked"
        self.speed_mps = 0.0
        self._log("error", f"{reason}: обʼїзд відсутній, робот зупинений")
        return False, "Обʼїзд відсутній"

    def _node_ahead(self) -> str | None:
        assert self.route is not None
        for i in range(self.segment + 1, len(self.route.node_ids)):
            if self.route.node_ids[i] is not None:
                return self.route.node_ids[i]
        return None

    def _node_behind(self) -> str | None:
        assert self.route is not None
        start = min(self.segment, len(self.route.node_ids) - 1)
        for i in range(start, -1, -1):
            if self.route.node_ids[i] is not None:
                return self.route.node_ids[i]
        return None

    # --- Крок симуляції --------------------------------------------------

    def tick(self, dt: float = TICK_S) -> None:
        if self.mode == "moving":
            if self.battery_pct <= 0.0:
                self.battery_pct = 0.0
                self.speed_mps = 0.0
                self.mode = "blocked"
                self._log("error", "Батарея розряджена, рух неможливий")
            else:
                self._drive(dt)
        else:
            self.speed_mps = max(0.0, self.speed_mps - DECEL_MPS2 * dt)

        self.battery_pct = max(0.0, self.battery_pct - BATTERY_IDLE_PER_S * dt)

    def _drive(self, dt: float) -> None:
        assert self.route is not None

        remaining = self.distance_remaining_m()

        # Профіль гальмування: v = sqrt(2*a*s) — найбільша швидкість, з якої
        # робот ще встигає зупинитися рівно в точці призначення. Обмеження
        # знизу відсутнє, тому робот доповзає до цілі, а не завмирає перед нею.
        cruise = min(self.target_speed_mps, math.sqrt(2 * DECEL_MPS2 * remaining))
        if cruise > self.speed_mps:
            self.speed_mps = min(cruise, self.speed_mps + ACCEL_MPS2 * dt)
        else:
            self.speed_mps = max(cruise, self.speed_mps - DECEL_MPS2 * dt)

        step = min(self.speed_mps * dt, remaining)
        self._advance(step)
        self.odometer_m += step
        self.battery_pct = max(0.0, self.battery_pct - step * BATTERY_PER_METER)

        if self.distance_remaining_m() <= 0.05:
            self.speed_mps = 0.0
            self.mode = "arrived"
            name = self.city.node(self.route.destination_id).name
            self._log("info", f"Прибуття: «{name}»")

    def _advance(self, step: float) -> None:
        assert self.route is not None
        lengths = self.route.segment_lengths

        while step > 0 and self.segment < len(lengths):
            left = lengths[self.segment] - self.segment_offset_m
            if step < left:
                self.segment_offset_m += step
                step = 0.0
            else:
                step -= left
                self.segment += 1
                self.segment_offset_m = 0.0

        index = min(self.segment, len(lengths) - 1)
        a, b = self.route.points[index], self.route.points[index + 1]
        if self.segment >= len(lengths):
            ratio = 1.0
        else:
            ratio = self.segment_offset_m / lengths[index] if lengths[index] else 1.0

        self.lat, self.lon = lerp_point(*a, *b, ratio)
        self.heading_deg = bearing_deg(*a, *b)
