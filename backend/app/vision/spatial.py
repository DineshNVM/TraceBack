"""
Approximate, human-readable position of an object inside a frame.

Uses detected furniture ("anchors") in the same frame: an object whose bottom edge rests
inside a bed/table/sofa/chair box is described as "on the bed". Otherwise it falls back to
the region of the frame. We describe; we never claim more precision than the image gives.
"""
from __future__ import annotations

from .detector import Box

ANCHOR_PHRASE = {
    "bed": "on the bed", "table": "on the table", "sofa": "on the sofa", "chair": "on the chair",
    "pillow": "on the bed, by the pillow",
}
NEAR_PHRASE = {"monitor": "near the monitor", "lamp": "near the lamp", "plant": "near the plant",
               "clock": "near the clock", "bed": "near the bed", "table": "near the table", "sofa": "near the sofa"}
SUPPORTS = ("pillow", "bed", "table", "sofa", "chair")


def _h(x: float) -> str:
    return "left" if x < 0.36 else "right" if x > 0.64 else "centre"


def _v(y: float) -> str:
    return "upper" if y < 0.36 else "lower" if y > 0.66 else "middle"


def _is_desk(table: Box, scene: list[Box]) -> bool:
    """A table with a monitor / keyboard / laptop standing on it reads better as a desk."""
    for a in scene:
        if a.category in ("monitor", "keyboard", "laptop"):
            ax = (a.x1 + a.x2) / 2
            if table.x1 <= ax <= table.x2 and table.y1 - 0.08 <= a.y2 <= table.y1 + (table.y2 - table.y1) * 0.5:
                return True
    return False


def describe(obj: Box, scene: list[Box]) -> tuple[str, str | None]:
    cx = (obj.x1 + obj.x2) / 2
    base_y = obj.y2 - (obj.y2 - obj.y1) * 0.15   # a point near where the object rests
    best, best_score = None, 0.0
    for a in scene:
        if a is obj or a.category not in SUPPORTS:
            continue
        if a.area < obj.area * 1.5:
            continue
        inside_x = a.x1 - 0.01 <= cx <= a.x2 + 0.01
        inside_y = a.y1 - 0.02 <= base_y <= a.y2 + 0.02
        if inside_x and inside_y:
            pr = SUPPORTS.index(a.category)
            score = 1.0 + (len(SUPPORTS) - pr) * 0.1 + a.confidence * 0.1
            if score > best_score:
                best, best_score = a, score
    if best is not None:
        rel = (cx - best.x1) / max(1e-6, best.x2 - best.x1)
        side = "towards the left side" if rel < 0.38 else "towards the right side" if rel > 0.62 else "near the middle"
        name = best.category
        if name == "table" and _is_desk(best, scene):
            name = "desk"
        phrase = ANCHOR_PHRASE.get(name, f"on the {name}")
        return f"{phrase.capitalize()}, {side}.", name

    # nearest non-supporting anchor
    near, nd = None, 9e9
    for a in scene:
        if a is obj or a.category not in NEAR_PHRASE:
            continue
        ax, ay = (a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2
        d = (ax - cx) ** 2 + (ay - (obj.y1 + obj.y2) / 2) ** 2
        if d < nd:
            near, nd = a, d
    region = f"{_v((obj.y1 + obj.y2) / 2)} {_h(cx)} of the frame".replace("middle centre", "centre")
    if near is not None and nd < 0.06:
        return f"{NEAR_PHRASE[near.category].capitalize()}, in the {region}.", near.category
    if obj.y2 > 0.9 and (obj.y2 - obj.y1) < 0.3:
        return f"Low in the frame, possibly on the floor ({_h(cx)} side).", "floor"
    return f"In the {region}.", None
