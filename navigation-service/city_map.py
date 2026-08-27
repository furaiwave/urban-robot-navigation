"""Спрощена модель дорожньої мережі центру Києва.

Вузли — реальні перехрестя/площі, ребра — ділянки вулиць між ними.
Це навмисне спрощення: граф побудований вручну, щоб демонстрація не
залежала від зовнішніх сервісів (Overpass API тощо), але координати
відповідають реальним об'єктам і коректно лягають на тайли OSM.
"""

from __future__ import annotations

from dataclasses import dataclass

from geo import haversine_m

BASE_NODE_ID = "maidan"


@dataclass(frozen=True, slots=True)
class Node:
    id: str
    name: str
    lat: float
    lon: float


@dataclass(frozen=True, slots=True)
class Edge:
    id: str
    a: str
    b: str
    street: str
    length_m: float


_NODES: tuple[Node, ...] = (
    Node("european_sq", "Європейська площа", 50.4531, 30.5265),
    Node("maidan", "Майдан Незалежності", 50.4502, 30.5238),
    Node("khreshchatyk_prorizna", "Хрещатик — Прорізна", 50.4477, 30.5227),
    Node("khreshchatyk_bh", "Хрещатик — Б. Хмельницького", 50.4452, 30.5222),
    Node("bessarabska", "Бессарабська площа", 50.4421, 30.5223),
    Node("mykhailivska_sq", "Михайлівська площа", 50.4534, 30.5188),
    Node("sofiivska_sq", "Софійська площа", 50.4528, 30.5148),
    Node("zoloti_vorota", "Золоті ворота", 50.4485, 30.5136),
    Node("opera", "Оперний театр", 50.4459, 30.5123),
    Node("universytet", "Університет", 50.4417, 30.5110),
    Node("pushkinska_prorizna", "Пушкінська — Прорізна", 50.4480, 30.5186),
    Node("pushkinska_bh", "Пушкінська — Б. Хмельницького", 50.4456, 30.5177),
    Node("pushkinska_shevchenka", "Пушкінська — бул. Шевченка", 50.4426, 30.5163),
    Node("yaroslaviv_val", "Ярославів Вал", 50.4508, 30.5110),
    Node("lvivska_sq", "Львівська площа", 50.4566, 30.5083),
    Node("instytutska", "Вулиця Інститутська", 50.4487, 30.5283),
    Node("hrushevskoho", "Вулиця Грушевського", 50.4468, 30.5313),
)

# (вулиця, вузол A, вузол B)
_STREET_SEGMENTS: tuple[tuple[str, str, str], ...] = (
    ("Хрещатик", "european_sq", "maidan"),
    ("Хрещатик", "maidan", "khreshchatyk_prorizna"),
    ("Хрещатик", "khreshchatyk_prorizna", "khreshchatyk_bh"),
    ("Хрещатик", "khreshchatyk_bh", "bessarabska"),
    ("Михайлівська", "maidan", "mykhailivska_sq"),
    ("Володимирський проїзд", "mykhailivska_sq", "sofiivska_sq"),
    ("Володимирська", "sofiivska_sq", "zoloti_vorota"),
    ("Володимирська", "zoloti_vorota", "opera"),
    ("Володимирська", "opera", "universytet"),
    ("Прорізна", "khreshchatyk_prorizna", "pushkinska_prorizna"),
    ("Прорізна", "pushkinska_prorizna", "zoloti_vorota"),
    ("Богдана Хмельницького", "khreshchatyk_bh", "pushkinska_bh"),
    ("Богдана Хмельницького", "pushkinska_bh", "opera"),
    ("Бульвар Шевченка", "bessarabska", "pushkinska_shevchenka"),
    ("Бульвар Шевченка", "pushkinska_shevchenka", "universytet"),
    ("Пушкінська", "pushkinska_prorizna", "pushkinska_bh"),
    ("Пушкінська", "pushkinska_bh", "pushkinska_shevchenka"),
    ("Ярославів Вал", "zoloti_vorota", "yaroslaviv_val"),
    ("Ярославів Вал", "yaroslaviv_val", "lvivska_sq"),
    ("Велика Житомирська", "sofiivska_sq", "lvivska_sq"),
    ("Інститутська", "maidan", "instytutska"),
    ("Інститутська", "instytutska", "hrushevskoho"),
    ("Грушевського", "hrushevskoho", "european_sq"),
)


class CityMap:
    """Незмінний неорієнтований граф вулиць із індексом суміжності."""

    def __init__(self, nodes: tuple[Node, ...], segments: tuple[tuple[str, str, str], ...]) -> None:
        self.nodes: dict[str, Node] = {n.id: n for n in nodes}

        self.edges: dict[str, Edge] = {}
        self.adjacency: dict[str, list[str]] = {n.id: [] for n in nodes}

        for street, a, b in segments:
            if a not in self.nodes or b not in self.nodes:
                raise ValueError(f"Ребро {a}->{b} посилається на неіснуючий вузол")
            edge_id = f"{a}__{b}"
            na, nb = self.nodes[a], self.nodes[b]
            self.edges[edge_id] = Edge(
                id=edge_id,
                a=a,
                b=b,
                street=street,
                length_m=round(haversine_m(na.lat, na.lon, nb.lat, nb.lon), 1),
            )
            self.adjacency[a].append(edge_id)
            self.adjacency[b].append(edge_id)

    def node(self, node_id: str) -> Node:
        return self.nodes[node_id]

    def other_end(self, edge: Edge, node_id: str) -> str:
        return edge.b if edge.a == node_id else edge.a

    def nearest_node(self, lat: float, lon: float) -> Node:
        """Прив'язка довільної точки (кліку оператора) до найближчого перехрестя."""
        return min(self.nodes.values(), key=lambda n: haversine_m(lat, lon, n.lat, n.lon))


CITY_MAP = CityMap(_NODES, _STREET_SEGMENTS)
