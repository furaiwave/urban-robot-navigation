"""Перевірка симулятора: доїзд до цілі, перепланування, розряд батареї."""

from __future__ import annotations

import pytest

from city_map import CITY_MAP
from geo import haversine_m
from simulator import RobotSimulator


def run_until(robot: RobotSimulator, *, max_seconds: float = 3000.0) -> float:
    """Крутить симуляцію, поки робот рухається. Повертає модельний час."""
    elapsed = 0.0
    while robot.mode == "moving" and elapsed < max_seconds:
        robot.tick(0.1)
        elapsed += 0.1
    return elapsed


@pytest.fixture
def robot() -> RobotSimulator:
    return RobotSimulator(CITY_MAP)


def test_starts_idle_at_base(robot: RobotSimulator) -> None:
    base = CITY_MAP.node("maidan")
    assert robot.mode == "idle"
    assert (robot.lat, robot.lon) == (base.lat, base.lon)
    assert robot.speed_mps == 0.0


def test_reaches_destination(robot: RobotSimulator) -> None:
    accepted, _ = robot.navigate("universytet")
    assert accepted

    planned = robot.route.total_m
    run_until(robot)

    goal = CITY_MAP.node("universytet")
    assert robot.mode == "arrived"
    assert haversine_m(robot.lat, robot.lon, goal.lat, goal.lon) < 1.0
    assert robot.speed_mps == 0.0
    # Одометр збігається із запланованою довжиною маршруту.
    assert robot.odometer_m == pytest.approx(planned, rel=0.01)


def test_speed_never_exceeds_target(robot: RobotSimulator) -> None:
    robot.set_speed(1.0)
    robot.navigate("lvivska_sq")
    while robot.mode == "moving":
        robot.tick(0.1)
        assert robot.speed_mps <= 1.0 + 1e-9


def test_pause_stops_movement_and_resume_continues(robot: RobotSimulator) -> None:
    robot.navigate("bessarabska")
    for _ in range(50):
        robot.tick(0.1)

    assert robot.pause() == (True, "Рух призупинено")
    for _ in range(50):
        robot.tick(0.1)
    assert robot.speed_mps == 0.0
    frozen = (robot.lat, robot.lon)

    assert robot.resume()[0]
    run_until(robot)
    assert robot.mode == "arrived"
    assert (robot.lat, robot.lon) != frozen


def test_stop_clears_route(robot: RobotSimulator) -> None:
    robot.navigate("bessarabska")
    robot.stop()
    assert robot.mode == "idle"
    assert robot.route is None
    assert robot.distance_remaining_m() == 0.0


def test_obstacle_on_route_triggers_replan(robot: RobotSimulator) -> None:
    robot.navigate("khreshchatyk_bh")
    original = list(robot.route.points)

    # Перешкода посеред Хрещатика, попереду робота.
    blocker = CITY_MAP.node("khreshchatyk_prorizna")
    robot.add_obstacle("roadworks", blocker.lat, blocker.lon, 60.0)

    assert robot.mode == "moving"
    assert robot.route.points != original
    assert not robot._route_is_obstructed()

    run_until(robot)
    goal = CITY_MAP.node("khreshchatyk_bh")
    assert robot.mode == "arrived"
    assert haversine_m(robot.lat, robot.lon, goal.lat, goal.lon) < 1.0


def test_robot_keeps_distance_from_obstacle(robot: RobotSimulator) -> None:
    robot.navigate("universytet")
    blocker = CITY_MAP.node("pushkinska_bh")
    robot.add_obstacle("closure", blocker.lat, blocker.lon, 80.0)

    while robot.mode == "moving":
        robot.tick(0.1)
        assert haversine_m(robot.lat, robot.lon, blocker.lat, blocker.lon) > 79.0

    assert robot.mode == "arrived"


def test_no_detour_blocks_the_robot(robot: RobotSimulator) -> None:
    robot.navigate("universytet")
    # Перекриваємо обидві вулиці, що ведуть до Університету.
    for node_id in ("opera", "pushkinska_shevchenka"):
        node = CITY_MAP.node(node_id)
        robot.add_obstacle("closure", node.lat, node.lon, 120.0)

    assert robot.mode == "blocked"
    assert robot.speed_mps == 0.0
    assert robot.events[0].level == "error"


def test_removing_obstacle_restores_movement(robot: RobotSimulator) -> None:
    robot.navigate("universytet")
    node = CITY_MAP.node("opera")
    first = robot.add_obstacle("closure", node.lat, node.lon, 120.0)
    node2 = CITY_MAP.node("pushkinska_shevchenka")
    robot.add_obstacle("closure", node2.lat, node2.lon, 120.0)
    assert robot.mode == "blocked"

    robot.remove_obstacle(first.id)
    assert robot.mode == "moving"
    run_until(robot)
    assert robot.mode == "arrived"


def test_empty_battery_blocks_the_robot(robot: RobotSimulator) -> None:
    robot.battery_pct = 0.05
    robot.navigate("lvivska_sq")
    run_until(robot)
    assert robot.mode == "blocked"
    assert robot.battery_pct == 0.0
    assert robot.speed_mps == 0.0


def test_battery_drain_matches_distance(robot: RobotSimulator) -> None:
    before = robot.battery_pct
    robot.navigate("khreshchatyk_prorizna")
    elapsed = run_until(robot)

    drained = before - robot.battery_pct
    expected = robot.odometer_m * 0.0035 + elapsed * 0.0008
    assert drained == pytest.approx(expected, abs=0.05)


def test_navigate_to_point_snaps_to_nearest_node(robot: RobotSimulator) -> None:
    # Точка на 30 м від Золотих воріт.
    accepted, _ = robot.navigate_to_point(50.4487, 30.5138)
    assert accepted
    assert robot.route.destination_id == "zoloti_vorota"


def test_unknown_destination_is_rejected(robot: RobotSimulator) -> None:
    accepted, message = robot.navigate("atlantis")
    assert not accepted
    assert robot.route is None
    assert "atlantis" in message
