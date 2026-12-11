"""Canonical object categories, natural-language synonyms and confusable groups."""
from __future__ import annotations

# Things people misplace (searchable, registrable).
BELONGINGS = [
    "headphones", "earphones", "phone", "wallet", "keys", "bag", "backpack", "bottle", "cup", "book",
    "remote", "laptop", "keyboard", "mouse", "shoe", "watch", "glasses", "charger", "cable", "toy",
    "teddy bear", "pen", "notebook", "tablet", "camera", "game controller", "cap", "umbrella", "scissors",
]
# Furniture / scene anchors used for spatial descriptions, not offered as belongings.
ANCHORS = ["bed", "table", "sofa", "chair", "pillow", "monitor", "lamp", "plant", "clock"]

DISPLAY = {
    "phone": "Phone", "remote": "Remote control", "cup": "Mug / cup", "teddy bear": "Teddy bear",
    "game controller": "Game controller", "cap": "Cap / hat",
}

SYNONYMS: dict[str, list[str]] = {
    "headphones": ["headphone", "headphones", "headset", "cans", "over-ear", "over ear"],
    "earphones": ["earphone", "earphones", "earbud", "earbuds", "airpods", "airpod", "buds", "in-ear"],
    "phone": ["phone", "mobile", "cellphone", "cell phone", "smartphone", "iphone", "android", "mobile phone"],
    "wallet": ["wallet", "purse", "billfold", "cardholder", "card holder"],
    "keys": ["key", "keys", "keychain", "key chain", "car keys", "house keys", "keyring"],
    "bag": ["bag", "handbag", "tote", "pouch", "sling"],
    "backpack": ["backpack", "rucksack", "schoolbag", "school bag", "knapsack"],
    "bottle": ["bottle", "water bottle", "flask", "thermos", "sipper"],
    "cup": ["cup", "mug", "coffee mug", "glass of"],
    "book": ["book", "novel", "textbook"],
    "remote": ["remote", "tv remote", "remote control", "controller remote", "clicker"],
    "laptop": ["laptop", "macbook", "notebook computer", "computer"],
    "keyboard": ["keyboard"],
    "mouse": ["mouse"],
    "shoe": ["shoe", "shoes", "sneaker", "sneakers", "slipper", "slippers", "trainers", "boots"],
    "watch": ["watch", "wristwatch", "smartwatch", "apple watch", "fitbit"],
    "glasses": ["glasses", "spectacles", "specs", "sunglasses", "eyeglasses", "shades"],
    "charger": ["charger", "adapter", "power adapter", "power brick", "laptop charger", "phone charger", "powerbank",
                "power bank"],
    "cable": ["cable", "cord", "usb cable", "wire", "lightning cable"],
    "toy": ["toy", "toys", "lego", "action figure", "doll"],
    "teddy bear": ["teddy", "teddy bear", "plushie", "stuffed toy", "soft toy"],
    "pen": ["pen", "pencil", "marker", "stylus"],
    "notebook": ["notebook", "notepad", "diary", "journal"],
    "tablet": ["tablet", "ipad", "kindle", "e-reader"],
    "camera": ["camera", "dslr", "gopro"],
    "game controller": ["game controller", "gamepad", "joystick", "joypad", "ps5 controller", "xbox controller"],
    "cap": ["cap", "hat", "beanie"],
    "umbrella": ["umbrella"],
    "scissors": ["scissors"],
}

# Detector classes that are easily confused. A registered object's sightings are looked for
# in every category of its group, then verified by visual similarity.
CONFUSABLE = [
    {"headphones", "earphones"},
    {"bag", "backpack"},
    {"cup", "bottle"},
    {"book", "notebook"},
    {"charger", "cable"},
    {"toy", "teddy bear"},
    {"phone", "remote"},
    {"phone", "tablet"},
    {"watch", "clock"},     # a watch face photographed close up is often detected as a clock
]

# COCO -> canonical (used when only the 80-class COCO fallback model is installed)
COCO_MAP = {
    "cell phone": "phone", "handbag": "bag", "backpack": "backpack", "bottle": "bottle", "cup": "cup",
    "book": "book", "remote": "remote", "laptop": "laptop", "keyboard": "keyboard", "mouse": "mouse",
    "teddy bear": "teddy bear", "scissors": "scissors", "umbrella": "umbrella", "clock": "clock",
    "bed": "bed", "dining table": "table", "couch": "sofa", "chair": "chair", "tv": "monitor",
    "potted plant": "plant", "suitcase": "bag", "wine glass": "cup", "sports ball": "toy",
}

# Categories the COCO-trained model knows well. For everything else (charger, earbuds, watch, wallet,
# keys, pen …) the COCO model can only answer with its nearest class, so its label is not trusted there.
COCO_OWNED = set(COCO_MAP.values()) - {"toy"}


def related_categories(cat: str) -> set[str]:
    out = {cat}
    for g in CONFUSABLE:
        if cat in g:
            out |= g
    return out


def display_name(cat: str) -> str:
    return DISPLAY.get(cat, cat.capitalize())
