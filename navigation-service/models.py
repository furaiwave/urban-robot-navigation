"""Схеми запитів і відповідей. Назви полів у JSON — camelCase,
щоб TypeScript-клієнти споживали їх без перетворень."""

from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

RobotMode = Literal["idle", "moving", "paused", "blocked", "arrived"]
ObstacleKind = Literal["roadworks", "crowd", "vehicle", "closure"]
EventLevel = Literal["info", "warning", "error"]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class GeoPoint(ApiModel):
    lat: float
    lon: float


class MapNodeDto(ApiModel):
    id: str
    name: str
    lat: float
    lon: float


class MapEdgeDto(ApiModel):
    id: str
    a: str
    b: str
    street: str
    length_m: float


class CityMapDto(ApiModel):
    nodes: list[MapNodeDto]
    edges: list[MapEdgeDto]
    base_node_id: str
    center: GeoPoint


class ObstacleDto(ApiModel):
    id: str
    kind: ObstacleKind
    lat: float
    lon: float
    radius_m: float
    blocked_edge_ids: list[str]


class RouteDto(ApiModel):
    destination_id: str
    destination_name: str
    node_ids: list[str]
    points: list[GeoPoint]
    streets: list[str]
    length_m: float


class TelemetryDto(ApiModel):
    mode: RobotMode
    position: GeoPoint
    heading_deg: float
    speed_mps: float
    target_speed_mps: float
    battery_pct: float
    odometer_m: float
    distance_remaining_m: float
    eta_s: float
    progress_pct: float


class EventDto(ApiModel):
    id: int
    ts: float
    level: EventLevel
    message: str


class NavigationStateDto(ApiModel):
    telemetry: TelemetryDto
    route: RouteDto | None
    obstacles: list[ObstacleDto]
    events: list[EventDto]


# --- Команди -------------------------------------------------------------
# Дискримінований union: поле `action` однозначно визначає набір інших полів,
# тому FastAPI відхилить, наприклад, {"action": "navigate"} без destinationId.


class NavigateCommand(ApiModel):
    action: Literal["navigate"]
    destination_id: str


class NavigateToPointCommand(ApiModel):
    """Клік оператора по карті: точка прив'язується до найближчого перехрестя."""

    action: Literal["navigateToPoint"]
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class PauseCommand(ApiModel):
    action: Literal["pause"]


class ResumeCommand(ApiModel):
    action: Literal["resume"]


class StopCommand(ApiModel):
    action: Literal["stop"]


class ReturnToBaseCommand(ApiModel):
    action: Literal["returnToBase"]


class SetSpeedCommand(ApiModel):
    action: Literal["setSpeed"]
    target_speed_mps: float = Field(ge=0.2, le=3.0)


Command = Annotated[
    Union[
        NavigateCommand,
        NavigateToPointCommand,
        PauseCommand,
        ResumeCommand,
        StopCommand,
        ReturnToBaseCommand,
        SetSpeedCommand,
    ],
    Field(discriminator="action"),
]


class ObstacleCreate(ApiModel):
    kind: ObstacleKind
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    radius_m: float = Field(default=45.0, ge=5.0, le=300.0)


class CommandResult(ApiModel):
    accepted: bool
    message: str
    state: NavigationStateDto
