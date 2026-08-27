"""Глобальний планувальник маршруту — A* по графу вулиць."""

from __future__ import annotations

import heapq
from dataclasses import dataclass

from city_map import CityMap, Node
from geo import haversine_m


@dataclass(frozen=True, slots=True)
class Route:
    node_ids: tuple[str, ...]
    edge_ids: tuple[str, ...]
    points: tuple[tuple[float, float], ...]
    length_m: float

    @property
    def streets(self) -> tuple[str, ...]:
        """Послідовність вулиць без повторів підряд — для текстового опису маршруту."""
        result: list[str] = []
        for street in self._street_sequence:
            if not result or result[-1] != street:
                result.append(street)
        return tuple(result)

    _street_sequence: tuple[str, ...] = ()


def plan_route(
    city: CityMap,
    start_id: str,
    goal_id: str,
    blocked_edge_ids: frozenset[str] = frozenset(),
) -> Route | None:
    """A* по графу вулиць. Заблоковані перешкодами ребра просто виключаються
    з розгляду, тому та сама функція обслуговує і початкове планування,
    і перепланування після появи перешкоди.

    Евристика — відстань по великому колу до цілі. Вона ніколи не перевищує
    реальну довжину шляху по вулицях, тобто допустима, і A* гарантує оптимум.
    """
    if start_id not in city.nodes or goal_id not in city.nodes:
        return None

    goal = city.node(goal_id)

    def heuristic(node: Node) -> float:
        return haversine_m(node.lat, node.lon, goal.lat, goal.lon)

    # (f, g, node_id) — f використовується як пріоритет, g потрібен для реконструкції
    open_heap: list[tuple[float, float, str]] = [(heuristic(city.node(start_id)), 0.0, start_id)]
    best_cost: dict[str, float] = {start_id: 0.0}
    came_from: dict[str, tuple[str, str]] = {}  # node_id -> (попередній вузол, ребро)
    closed: set[str] = set()

    while open_heap:
        _, cost, current = heapq.heappop(open_heap)
        if current == goal_id:
            return _build_route(city, start_id, goal_id, came_from)
        if current in closed:
            continue
        closed.add(current)

        for edge_id in city.adjacency[current]:
            if edge_id in blocked_edge_ids:
                continue
            edge = city.edges[edge_id]
            neighbour = city.other_end(edge, current)
            if neighbour in closed:
                continue
            new_cost = cost + edge.length_m
            if new_cost < best_cost.get(neighbour, float("inf")):
                best_cost[neighbour] = new_cost
                came_from[neighbour] = (current, edge_id)
                heapq.heappush(open_heap, (new_cost + heuristic(city.node(neighbour)), new_cost, neighbour))

    return None


def _build_route(
    city: CityMap,
    start_id: str,
    goal_id: str,
    came_from: dict[str, tuple[str, str]],
) -> Route:
    node_ids: list[str] = [goal_id]
    edge_ids: list[str] = []
    cursor = goal_id
    while cursor != start_id:
        previous, edge_id = came_from[cursor]
        node_ids.append(previous)
        edge_ids.append(edge_id)
        cursor = previous
    node_ids.reverse()
    edge_ids.reverse()

    points = tuple((city.node(n).lat, city.node(n).lon) for n in node_ids)
    length = sum(city.edges[e].length_m for e in edge_ids)
    streets = tuple(city.edges[e].street for e in edge_ids)

    return Route(
        node_ids=tuple(node_ids),
        edge_ids=tuple(edge_ids),
        points=points,
        length_m=round(length, 1),
        _street_sequence=streets,
    )
