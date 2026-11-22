from pathlib import Path

from django.conf import settings

CHANNELS = ("dapi", "red", "green", "composite")


def storage_root() -> Path:
    return Path(settings.STORAGE_ROOT)


def preview_path(image_id: int, channel: str) -> Path:
    return storage_root() / "previews" / str(int(image_id)) / f"{channel}.png"


def available_channels(image_id: int):
    return [c for c in CHANNELS if preview_path(image_id, c).is_file()]


def resolve_in_storage(relative_path: str) -> Path:
    root = storage_root().resolve()
    path = (root / relative_path).resolve()
    if root not in path.parents:
        raise ValueError("Đường dẫn nằm ngoài vùng lưu trữ.")
    return path
