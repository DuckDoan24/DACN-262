from shapely.geometry import Point, Polygon
from shapely.prepared import prep


def _coords(points):
    coords = [(float(p["x"]), float(p["y"])) for p in points]
    if len(coords) < 3:
        raise ValueError("Đường bao nhân cần ít nhất 3 điểm.")
    return coords


def points_to_polygon(points) -> Polygon:
    poly = Polygon(_coords(points))
    if poly.is_empty or poly.area <= 0:
        raise ValueError("Đường bao nhân có diện tích bằng 0.")
    if not poly.is_valid:
        raise ValueError("Đường bao nhân bị tự cắt nhau.")
    return poly


def _lenient_polygon(points):
    poly = Polygon(_coords(points))
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.is_empty:
        raise ValueError("Đa giác rỗng.")
    return poly


class CellIndex:

    def __init__(self, cells):
        entries = []
        for cell in cells:
            try:
                polygon = _lenient_polygon(cell.position["points"])
            except (KeyError, TypeError, ValueError):
                continue
            entries.append((cell.is_excluded, cell.id, prep(polygon)))
        entries.sort(key=lambda e: (e[0], e[1]))
        self._entries = entries

    def locate(self, x, y):
        point = Point(float(x), float(y))
        for _, cell_id, prepared in self._entries:
            if prepared.covers(point):
                return cell_id
        return None
