"""HTTP-фасад сервісу навігації.

Симуляція крутиться у фоновій задачі event loop. Усі обробники оголошені
як async, тому виконуються в тому самому потоці, що й крок симуляції —
стан робота не потребує блокувань.
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import AsyncIterator

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from city_map import BASE_NODE_ID, CITY_MAP
from geo import distance_point_to_segment_m
from models import (
    CityMapDto,
    Command,
    CommandResult,
    EventDto,
    GeoPoint,
    MapEdgeDto,
    MapNodeDto,
    NavigationStateDto,
    ObstacleCreate,
    ObstacleDto,
    RouteDto,
    TelemetryDto,
)
from simulator import TICK_S, RobotSimulator

robot = RobotSimulator(CITY_MAP)


async def _simulation_loop() -> None:
    while True:
        robot.tick(TICK_S)
        await asyncio.sleep(TICK_S)


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    task = asyncio.create_task(_simulation_loop())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Urban Robot Navigation Service", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- Складання відповіді -------------------------------------------------


def build_state() -> NavigationStateDto:
    remaining = robot.distance_remaining_m()

    route: RouteDto | None = None
    if robot.route is not None:
        total = robot.route.total_m
        route = RouteDto(
            destination_id=robot.route.destination_id,
            destination_name=CITY_MAP.node(robot.route.destination_id).name,
            node_ids=[n for n in robot.route.node_ids if n is not None],
            points=[GeoPoint(lat=lat, lon=lon) for lat, lon in robot.route.points],
            streets=robot.route.streets,
            length_m=round(total, 1),
        )
        progress = 100.0 if total == 0 else (total - remaining) / total * 100.0
    else:
        progress = 0.0

    telemetry = TelemetryDto(
        mode=robot.mode,
        position=GeoPoint(lat=robot.lat, lon=robot.lon),
        heading_deg=round(robot.heading_deg, 1),
        speed_mps=round(robot.speed_mps, 2),
        target_speed_mps=robot.target_speed_mps,
        battery_pct=round(robot.battery_pct, 2),
        odometer_m=round(robot.odometer_m, 1),
        distance_remaining_m=round(remaining, 1),
        eta_s=round(remaining / max(robot.target_speed_mps, 0.1), 1),
        progress_pct=round(max(0.0, min(100.0, progress)), 1),
    )

    return NavigationStateDto(
        telemetry=telemetry,
        route=route,
        obstacles=[
            ObstacleDto(
                id=o.id,
                kind=o.kind,
                lat=o.lat,
                lon=o.lon,
                radius_m=o.radius_m,
                blocked_edge_ids=_edges_blocked_by(o.lat, o.lon, o.radius_m),
            )
            for o in robot.obstacles.values()
        ],
        events=[
            EventDto(id=e.id, ts=e.ts, level=e.level, message=e.message) for e in robot.events
        ],
    )


def _edges_blocked_by(lat: float, lon: float, radius_m: float) -> list[str]:
    """Ділянки вулиць, які перекриває конкретна перешкода — щоб фронтенд
    міг підсвітити їх на карті."""
    result: list[str] = []
    for edge in CITY_MAP.edges.values():
        a, b = CITY_MAP.node(edge.a), CITY_MAP.node(edge.b)
        if distance_point_to_segment_m(lat, lon, a.lat, a.lon, b.lat, b.lon) <= radius_m:
            result.append(edge.id)
    return sorted(result)


# --- Маршрути ------------------------------------------------------------


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/map", response_model=CityMapDto)
async def get_map() -> CityMapDto:
    nodes = list(CITY_MAP.nodes.values())
    return CityMapDto(
        nodes=[MapNodeDto(id=n.id, name=n.name, lat=n.lat, lon=n.lon) for n in nodes],
        edges=[
            MapEdgeDto(id=e.id, a=e.a, b=e.b, street=e.street, length_m=e.length_m)
            for e in CITY_MAP.edges.values()
        ],
        base_node_id=BASE_NODE_ID,
        center=GeoPoint(
            lat=sum(n.lat for n in nodes) / len(nodes),
            lon=sum(n.lon for n in nodes) / len(nodes),
        ),
    )


@app.get("/state", response_model=NavigationStateDto)
async def get_state() -> NavigationStateDto:
    return build_state()


@app.post("/command", response_model=CommandResult)
async def post_command(command: Command = Body(...)) -> CommandResult:
    match command.action:
        case "navigate":
            accepted, message = robot.navigate(command.destination_id)
        case "navigateToPoint":
            accepted, message = robot.navigate_to_point(command.lat, command.lon)
        case "pause":
            accepted, message = robot.pause()
        case "resume":
            accepted, message = robot.resume()
        case "stop":
            accepted, message = robot.stop()
        case "returnToBase":
            accepted, message = robot.return_to_base()
        case "setSpeed":
            accepted, message = robot.set_speed(command.target_speed_mps)

    return CommandResult(accepted=accepted, message=message, state=build_state())


@app.post("/obstacles", response_model=CommandResult)
async def add_obstacle(payload: ObstacleCreate) -> CommandResult:
    obstacle = robot.add_obstacle(payload.kind, payload.lat, payload.lon, payload.radius_m)
    return CommandResult(
        accepted=True, message=f"Перешкоду {obstacle.id} додано", state=build_state()
    )


@app.delete("/obstacles/{obstacle_id}", response_model=CommandResult)
async def delete_obstacle(obstacle_id: str) -> CommandResult:
    if not robot.remove_obstacle(obstacle_id):
        raise HTTPException(status_code=404, detail=f"Перешкоду {obstacle_id} не знайдено")
    return CommandResult(accepted=True, message="Перешкоду знято", state=build_state())


@app.delete("/obstacles", response_model=CommandResult)
async def clear_obstacles() -> CommandResult:
    robot.clear_obstacles()
    return CommandResult(accepted=True, message="Усі перешкоди знято", state=build_state())


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
