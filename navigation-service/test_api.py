"""Перевірка HTTP-контракту: формат відповідей і відхилення некоректних команд."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

import app as app_module
from city_map import CITY_MAP
from simulator import RobotSimulator


@pytest.fixture
def client() -> Iterator[TestClient]:
    # Свіжий робот на кожен тест; фонову симуляцію не запускаємо,
    # щоб перевіряти саме реакцію на команди, а не хід часу.
    app_module.robot = RobotSimulator(CITY_MAP)
    with TestClient(app_module.app) as test_client:
        yield test_client


def test_health(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok"}


def test_map_is_camel_cased_and_complete(client: TestClient) -> None:
    body = client.get("/map").json()
    assert set(body) == {"nodes", "edges", "baseNodeId", "center"}
    assert len(body["nodes"]) == len(CITY_MAP.nodes)
    assert len(body["edges"]) == len(CITY_MAP.edges)
    assert body["baseNodeId"] == "maidan"
    assert set(body["edges"][0]) == {"id", "a", "b", "street", "lengthM"}


def test_initial_state(client: TestClient) -> None:
    body = client.get("/state").json()
    assert body["telemetry"]["mode"] == "idle"
    assert body["route"] is None
    assert body["obstacles"] == []
    assert body["telemetry"]["speedMps"] == 0.0


def test_navigate_command_builds_route(client: TestClient) -> None:
    body = client.post(
        "/command", json={"action": "navigate", "destinationId": "universytet"}
    ).json()

    assert body["accepted"] is True
    route = body["state"]["route"]
    assert route["destinationId"] == "universytet"
    assert route["destinationName"] == "Університет"
    assert route["lengthM"] > 0
    assert len(route["points"]) >= 2
    assert body["state"]["telemetry"]["mode"] == "moving"


def test_navigate_to_point_snaps_to_node(client: TestClient) -> None:
    body = client.post(
        "/command", json={"action": "navigateToPoint", "lat": 50.4487, "lon": 30.5138}
    ).json()
    assert body["state"]["route"]["destinationId"] == "zoloti_vorota"


def test_invalid_commands_are_rejected(client: TestClient) -> None:
    for payload in (
        {"action": "navigate"},                       # немає destinationId
        {"action": "setSpeed", "targetSpeedMps": 99},  # поза допустимим діапазоном
        {"action": "teleport"},                        # невідома дія
        {"action": "navigateToPoint", "lat": 500, "lon": 30.5},  # неможлива широта
    ):
        assert client.post("/command", json=payload).status_code == 422, payload


def test_unknown_destination_is_reported_not_crashed(client: TestClient) -> None:
    response = client.post("/command", json={"action": "navigate", "destinationId": "atlantis"})
    assert response.status_code == 200
    assert response.json()["accepted"] is False


def test_obstacle_lifecycle(client: TestClient) -> None:
    client.post("/command", json={"action": "navigate", "destinationId": "khreshchatyk_bh"})

    node = CITY_MAP.node("khreshchatyk_prorizna")
    created = client.post(
        "/obstacles",
        json={"kind": "roadworks", "lat": node.lat, "lon": node.lon, "radiusM": 60},
    ).json()

    obstacles = created["state"]["obstacles"]
    assert len(obstacles) == 1
    assert obstacles[0]["kind"] == "roadworks"
    assert obstacles[0]["blockedEdgeIds"], "перешкода має перекривати хоча б одну ділянку"
    assert created["state"]["telemetry"]["mode"] == "moving"

    obstacle_id = obstacles[0]["id"]
    removed = client.delete(f"/obstacles/{obstacle_id}").json()
    assert removed["state"]["obstacles"] == []

    assert client.delete(f"/obstacles/{obstacle_id}").status_code == 404


def test_clear_obstacles(client: TestClient) -> None:
    node = CITY_MAP.node("opera")
    client.post(
        "/obstacles", json={"kind": "crowd", "lat": node.lat, "lon": node.lon, "radiusM": 50}
    )
    body = client.delete("/obstacles").json()
    assert body["state"]["obstacles"] == []


def test_pause_resume_stop(client: TestClient) -> None:
    client.post("/command", json={"action": "navigate", "destinationId": "bessarabska"})

    paused = client.post("/command", json={"action": "pause"}).json()
    assert paused["state"]["telemetry"]["mode"] == "paused"

    resumed = client.post("/command", json={"action": "resume"}).json()
    assert resumed["state"]["telemetry"]["mode"] == "moving"

    stopped = client.post("/command", json={"action": "stop"}).json()
    assert stopped["state"]["telemetry"]["mode"] == "idle"
    assert stopped["state"]["route"] is None


def test_set_speed_is_reflected_in_telemetry(client: TestClient) -> None:
    body = client.post("/command", json={"action": "setSpeed", "targetSpeedMps": 2.5}).json()
    assert body["state"]["telemetry"]["targetSpeedMps"] == 2.5


def test_return_to_base(client: TestClient) -> None:
    client.post("/command", json={"action": "navigate", "destinationId": "lvivska_sq"})
    body = client.post("/command", json={"action": "returnToBase"}).json()
    assert body["state"]["route"]["destinationId"] == "maidan"
