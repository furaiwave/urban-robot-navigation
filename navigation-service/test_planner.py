"""Перевірка планувальника: оптимальність, зв'язність, обхід перешкод."""

from __future__ import annotations

import heapq

import pytest

from city_map import CITY_MAP
from planner import plan_route


def dijkstra_cost(start: str, goal: str, blocked: frozenset[str] = frozenset()) -> float | None:
    """Незалежна від A* реалізація — еталон для порівняння вартості."""
    heap: list[tuple[float, str]] = [(0.0, start)]
    seen: dict[str, float] = {start: 0.0}
    while heap:
        cost, node = heapq.heappop(heap)
        if node == goal:
            return cost
        if cost > seen.get(node, float("inf")):
            continue
        for edge_id in CITY_MAP.adjacency[node]:
            if edge_id in blocked:
                continue
            edge = CITY_MAP.edges[edge_id]
            other = CITY_MAP.other_end(edge, node)
            new_cost = cost + edge.length_m
            if new_cost < seen.get(other, float("inf")):
                seen[other] = new_cost
                heapq.heappush(heap, (new_cost, other))
    return None


ALL_NODES = sorted(CITY_MAP.nodes)


def test_graph_is_connected() -> None:
    for node_id in ALL_NODES:
        assert plan_route(CITY_MAP, "maidan", node_id) is not None, node_id


@pytest.mark.parametrize("start", ALL_NODES)
@pytest.mark.parametrize("goal", ALL_NODES)
def test_astar_matches_dijkstra(start: str, goal: str) -> None:
    """A* з допустимою евристикою має давати ту саму вартість, що й Дейкстра."""
    route = plan_route(CITY_MAP, start, goal)
    assert route is not None
    assert route.length_m == pytest.approx(dijkstra_cost(start, goal), abs=0.5)


def test_route_is_continuous() -> None:
    route = plan_route(CITY_MAP, "lvivska_sq", "hrushevskoho")
    assert route is not None
    assert len(route.edge_ids) == len(route.node_ids) - 1
    for i, edge_id in enumerate(route.edge_ids):
        edge = CITY_MAP.edges[edge_id]
        assert {edge.a, edge.b} == {route.node_ids[i], route.node_ids[i + 1]}


def test_same_node_route_is_empty() -> None:
    route = plan_route(CITY_MAP, "maidan", "maidan")
    assert route is not None
    assert route.length_m == 0.0
    assert route.edge_ids == ()


def test_blocked_edge_forces_detour() -> None:
    direct = plan_route(CITY_MAP, "maidan", "khreshchatyk_bh")
    assert direct is not None
    blocked = frozenset(direct.edge_ids[:1])

    detour = plan_route(CITY_MAP, "maidan", "khreshchatyk_bh", blocked_edge_ids=blocked)
    assert detour is not None
    assert not set(detour.edge_ids) & blocked
    assert detour.length_m > direct.length_m


def test_fully_blocked_goal_is_unreachable() -> None:
    blocked = frozenset(CITY_MAP.adjacency["universytet"])
    assert plan_route(CITY_MAP, "maidan", "universytet", blocked_edge_ids=blocked) is None


def test_unknown_node_returns_none() -> None:
    assert plan_route(CITY_MAP, "maidan", "atlantis") is None
