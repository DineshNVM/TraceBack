"""
Illustrated sample rooms for DEMO MODE.

These are clearly-labelled illustrations, NOT camera captures. Because we draw every object
ourselves, each sample annotation's bounding box is exactly where the object is drawn.
Canvas: 1600 x 900 (16:9, like a webcam frame).
"""
from __future__ import annotations

from dataclasses import dataclass, field

W, H = 1600, 900


@dataclass
class Drawn:
    svg: str
    box: tuple[float, float, float, float]  # pixel x1,y1,x2,y2


@dataclass
class Scene:
    parts: list[str] = field(default_factory=list)
    boxes: list[tuple[str, float, tuple[float, float, float, float]]] = field(default_factory=list)

    def add(self, cat: str, conf: float, d: Drawn | None = None, box=None, svg: str = "") -> None:
        if d is not None:
            self.parts.append(d.svg)
            box = d.box
        elif svg:
            self.parts.append(svg)
        if box is not None and cat:
            self.boxes.append((cat, conf, box))

    def norm_boxes(self):
        return [(c, conf, (b[0] / W, b[1] / H, b[2] / W, b[3] / H)) for c, conf, b in self.boxes]

    def render(self, caption: str) -> str:
        return SVG_HEAD + "".join(self.parts) + _overlay(caption) + "</svg>"


def P(pts) -> str:
    return " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)


SVG_HEAD = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs>
 <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2233"/><stop offset="1" stop-color="#262f44"/></linearGradient>
 <linearGradient id="wallL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#121826"/><stop offset="1" stop-color="#1d2536"/></linearGradient>
 <linearGradient id="wallR" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#111623"/><stop offset="1" stop-color="#1c2334"/></linearGradient>
 <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2f2a"/><stop offset="1" stop-color="#1f1916"/></linearGradient>
 <linearGradient id="ceil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1019"/><stop offset="1" stop-color="#151b28"/></linearGradient>
 <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1a3a"/><stop offset="0.6" stop-color="#1b3266"/><stop offset="1" stop-color="#3b3f7a"/></linearGradient>
 <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a5a42"/><stop offset="1" stop-color="#5b412f"/></linearGradient>
 <linearGradient id="woodDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3424"/><stop offset="1" stop-color="#33241a"/></linearGradient>
 <linearGradient id="sheet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfd6e4"/><stop offset="1" stop-color="#9aa4b8"/></linearGradient>
 <linearGradient id="blanket" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a4f7a"/><stop offset="1" stop-color="#243556"/></linearGradient>
 <linearGradient id="fabric" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a6478"/><stop offset="1" stop-color="#3a4254"/></linearGradient>
 <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a6fd6"/><stop offset="0.5" stop-color="#5a3fd0"/><stop offset="1" stop-color="#16c6d8"/></linearGradient>
 <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f3f6"/><stop offset="0.5" stop-color="#a9b0bb"/><stop offset="1" stop-color="#e3e6ea"/></linearGradient>
 <radialGradient id="lampGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffd59a" stop-opacity="0.55"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient>
 <radialGradient id="winGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#6d8cff" stop-opacity="0.25"/><stop offset="1" stop-color="#6d8cff" stop-opacity="0"/></radialGradient>
 <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></radialGradient>
 <radialGradient id="shadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
 <filter id="blur6"><feGaussianBlur stdDeviation="6"/></filter>
 <filter id="blur2"><feGaussianBlur stdDeviation="2"/></filter>
 <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.06 0"/></filter>
</defs>
"""

BACK = (230, 70, 1370, 560)   # back wall rectangle


def shell(floor_color: str = "url(#floor)", wall: str = "url(#wall)") -> str:
    x1, y1, x2, y2 = BACK
    s = [
        f'<rect width="{W}" height="{H}" fill="#0b0e15"/>',
        f'<polygon points="{P([(0,0),(W,0),(x2,y1),(x1,y1)])}" fill="url(#ceil)"/>',
        f'<rect x="{x1}" y="{y1}" width="{x2-x1}" height="{y2-y1}" fill="{wall}"/>',
        f'<polygon points="{P([(0,0),(x1,y1),(x1,y2),(0,H)])}" fill="url(#wallL)"/>',
        f'<polygon points="{P([(W,0),(x2,y1),(x2,y2),(W,H)])}" fill="url(#wallR)"/>',
        f'<polygon points="{P([(0,H),(x1,y2),(x2,y2),(W,H)])}" fill="{floor_color}"/>',
    ]
    # floor planks converging to the vanishing point
    vx, vy = 800, 300
    for i in range(-9, 10):
        bx = 800 + i * 120
        t = (y2 - vy) / (H - vy)
        sx = vx + (bx - vx) * t
        s.append(f'<line x1="{sx:.1f}" y1="{y2}" x2="{bx}" y2="{H}" stroke="#000" stroke-opacity="0.18" stroke-width="2"/>')
    for yy in (600, 660, 740, 840):
        s.append(f'<line x1="0" y1="{yy}" x2="{W}" y2="{yy}" stroke="#000" stroke-opacity="0.07" stroke-width="2"/>')
    # skirting
    s.append(f'<rect x="{x1}" y="{y2-10}" width="{x2-x1}" height="10" fill="#0f131c" opacity="0.7"/>')
    return "".join(s)


def window(x: float, y: float, w: float, h: float) -> str:
    lights = []
    import random
    rnd = random.Random(int(x * 7 + y))
    for i in range(26):
        lx = x + 12 + rnd.random() * (w - 30)
        ly = y + h * 0.45 + rnd.random() * (h * 0.5)
        lights.append(f'<rect x="{lx:.0f}" y="{ly:.0f}" width="4" height="6" fill="#ffd27a" opacity="{0.4 + rnd.random()*0.5:.2f}"/>')
    sky = "".join(f'<rect x="{x+10+i*((w-20)/7):.0f}" y="{y+h*(0.35+0.25*rnd.random()):.0f}" width="{(w-20)/7-6:.0f}" height="{h:.0f}" fill="#0d1630" opacity="0.9"/>' for i in range(7))
    return (f'<ellipse cx="{x+w/2}" cy="{y+h/2}" rx="{w*0.9}" ry="{h*0.9}" fill="url(#winGlow)"/>'
            f'<rect x="{x-8}" y="{y-8}" width="{w+16}" height="{h+16}" rx="4" fill="#0b0f18"/>'
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="url(#night)"/>{sky}{"".join(lights)}'
            f'<line x1="{x+w/2}" y1="{y}" x2="{x+w/2}" y2="{y+h}" stroke="#0b0f18" stroke-width="6"/>'
            f'<line x1="{x}" y1="{y+h*0.42}" x2="{x+w}" y2="{y+h*0.42}" stroke="#0b0f18" stroke-width="5"/>'
            f'<path d="M{x-30},{y-14} q20,{h*0.6} -6,{h+40} l40,0 q-14,-{h*0.5} 6,-{h+40}z" fill="#2c3a5c" opacity="0.95"/>'
            f'<path d="M{x+w+30},{y-14} q-20,{h*0.6} 6,{h+40} l-40,0 q14,-{h*0.5} -6,-{h+40}z" fill="#2c3a5c" opacity="0.95"/>')


def soft_shadow(cx, cy, rx, ry, op=1.0) -> str:
    return f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="url(#shadow)" opacity="{op}"/>'


# ----------------------------------------------------------------- furniture
def bed(x1=880, y_head=330, y_top=520, y_front=770, x_l_front=760, x_r_front=1540, x2=1390) -> tuple[str, tuple]:
    s = [soft_shadow((x_l_front + x_r_front) / 2, y_front + 40, 460, 50)]
    s.append(f'<rect x="{x1+10}" y="{y_head}" width="{x2-x1-20}" height="{y_top-y_head+20}" rx="18" fill="url(#woodDark)"/>')
    s.append(f'<rect x="{x1+30}" y="{y_head+18}" width="{x2-x1-60}" height="{y_top-y_head-10}" rx="12" fill="#3d2c20" opacity="0.6"/>')
    top = [(x1, y_top), (x2, y_top), (x_r_front, y_front), (x_l_front, y_front)]
    s.append(f'<polygon points="{P(top)}" fill="url(#sheet)"/>')
    s.append(f'<polygon points="{P([(x_l_front,y_front),(x_r_front,y_front),(x_r_front,y_front+60),(x_l_front,y_front+60)])}" fill="#7f889c"/>')
    s.append(f'<polygon points="{P([(x_l_front,y_front+60),(x_r_front,y_front+60),(x_r_front,y_front+86),(x_l_front,y_front+86)])}" fill="#2a1f17"/>')
    # blanket over lower 55%
    by = y_top + (y_front - y_top) * 0.42
    bl = x1 + (x_l_front - x1) * 0.42 - 6
    br = x2 + (x_r_front - x2) * 0.42 + 6
    s.append(f'<path d="M{bl},{by} C{bl+200},{by-14} {br-200},{by+12} {br},{by} L{x_r_front+8},{y_front} L{x_r_front+8},{y_front+64} L{x_l_front-8},{y_front+64} L{x_l_front-8},{y_front} Z" fill="url(#blanket)"/>')
    for i in range(4):
        fx = bl + 120 + i * 150
        s.append(f'<path d="M{fx},{by+8} q30,90 -10,{y_front-by}" stroke="#16223d" stroke-opacity="0.45" stroke-width="5" fill="none"/>')
    # pillows
    s.append(f'<rect x="{x1+40}" y="{y_top-36}" width="210" height="70" rx="30" fill="#e7ebf3"/>')
    s.append(f'<rect x="{x2-250}" y="{y_top-36}" width="210" height="70" rx="30" fill="#dde2ec"/>')
    box = (x_l_front, y_top - 40, x_r_front, y_front + 86)
    return "".join(s), box


def bed_surface_y(t: float, y_top=520, y_front=770) -> float:
    return y_top + (y_front - y_top) * t


def desk(x1=250, x2=720, y=470, depth=58, leg=150) -> tuple[str, tuple]:
    s = [soft_shadow((x1 + x2) / 2, y + depth + leg, (x2 - x1) * 0.6, 26)]
    s.append(f'<polygon points="{P([(x1+14,y),(x2-14,y),(x2+18,y+depth),(x1-18,y+depth)])}" fill="url(#wood)"/>')
    s.append(f'<rect x="{x1-18}" y="{y+depth}" width="{x2-x1+36}" height="16" fill="#4a3526"/>')
    for lx in (x1 - 6, x2 + 2):
        s.append(f'<rect x="{lx}" y="{y+depth+16}" width="12" height="{leg}" fill="#2b2019"/>')
    s.append(f'<rect x="{x2-170}" y="{y+depth+16}" width="150" height="70" rx="4" fill="#3c2b1f"/>')
    s.append(f'<rect x="{x2-110}" y="{y+depth+44}" width="34" height="5" rx="2" fill="#a88763"/>')
    return "".join(s), (x1 - 18, y, x2 + 18, y + depth + 16 + leg)


def monitor(cx=460, base_y=478, w=250, h=150) -> tuple[str, tuple]:
    x, y = cx - w / 2, base_y - h - 34
    s = (f'<rect x="{cx-38}" y="{base_y-8}" width="76" height="8" rx="3" fill="#20242c"/>'
         f'<rect x="{cx-7}" y="{base_y-36}" width="14" height="30" fill="#2a2f38"/>'
         f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="#0d1017"/>'
         f'<rect x="{x+8}" y="{y+8}" width="{w-16}" height="{h-16}" rx="4" fill="url(#screen)" opacity="0.85"/>'
         f'<path d="M{x+8},{y+h*0.65} C{x+w*0.3},{y+h*0.35} {x+w*0.6},{y+h*0.95} {x+w-8},{y+h*0.4} L{x+w-8},{y+h-8} L{x+8},{y+h-8}Z" fill="#0b1630" opacity="0.5"/>'
         f'<ellipse cx="{cx}" cy="{y+h/2}" rx="{w*0.7}" ry="{h*0.8}" fill="#4a7dff" opacity="0.06"/>')
    return s, (x, y, x + w, base_y)


def lamp(cx=640, base_y=478, glow=True) -> tuple[str, tuple]:
    s = ((f'<ellipse cx="{cx}" cy="{base_y-90}" rx="220" ry="170" fill="url(#lampGlow)"/>' if glow else "") +
         f'<ellipse cx="{cx}" cy="{base_y-3}" rx="26" ry="6" fill="#1b1f27"/>'
         f'<rect x="{cx-3}" y="{base_y-78}" width="6" height="76" fill="#2a2f38"/>'
         f'<path d="M{cx-40},{base_y-80} L{cx+40},{base_y-80} L{cx+24},{base_y-128} L{cx-24},{base_y-128}Z" fill="#f2d7a8"/>'
         f'<ellipse cx="{cx}" cy="{base_y-80}" rx="40" ry="6" fill="#ffe7b8"/>')
    return s, (cx - 40, base_y - 128, cx + 40, base_y)


def chair(cx=520, y=700) -> tuple[str, tuple]:
    s = (soft_shadow(cx, y + 70, 120, 22) +
         f'<rect x="{cx-80}" y="{y-200}" width="160" height="150" rx="26" fill="url(#fabric)"/>'
         f'<rect x="{cx-95}" y="{y-60}" width="190" height="46" rx="18" fill="#4a5366"/>'
         f'<rect x="{cx-6}" y="{y-14}" width="12" height="54" fill="#1d2129"/>'
         f'<path d="M{cx-70},{y+60} L{cx},{y+38} L{cx+70},{y+60}" stroke="#1d2129" stroke-width="9" fill="none" stroke-linecap="round"/>')
    return s, (cx - 95, y - 200, cx + 95, y + 64)


def shelf(x=40, y=260, w=150) -> str:
    s = [f'<polygon points="{P([(x,y+w*0.12),(x+w,y),(x+w,y+12),(x,y+w*0.12+14)])}" fill="#3b2b20"/>']
    colors = ["#c0504d", "#4f81bd", "#9bbb59", "#e0b04a", "#8064a2", "#4bacc6"]
    bx = x + 8
    for i, c in enumerate(colors):
        bw = 14 + (i % 3) * 3
        bh = 54 + (i * 7) % 20
        by = y + w * 0.12 * (1 - (bx - x) / w) - bh + 4
        s.append(f'<rect x="{bx:.0f}" y="{by:.0f}" width="{bw}" height="{bh}" fill="{c}" opacity="0.85"/>')
        bx += bw + 3
    return "".join(s)


def plant(cx=1460, base_y=640, s=1.0) -> tuple[str, tuple]:
    leaves = "".join(
        f'<path d="M{cx},{base_y-60*s} q{dx*s},{-dy*s} {dx*1.6*s},{-dy*0.6*s} q{-dx*0.9*s},{dy*0.1*s} {-dx*1.6*s},{dy*0.6*s}z" fill="{c}"/>'
        for dx, dy, c in [(-40, 120, "#2f6b4f"), (35, 140, "#3a8a63"), (-15, 170, "#2c7a57"), (55, 90, "#25583f"), (-60, 80, "#3f9670")])
    sv = (soft_shadow(cx, base_y + 4, 60 * s, 12 * s) + leaves +
          f'<path d="M{cx-40*s},{base_y-70*s} L{cx+40*s},{base_y-70*s} L{cx+30*s},{base_y} L{cx-30*s},{base_y}Z" fill="#c8b8a6"/>')
    return sv, (cx - 70 * s, base_y - 240 * s, cx + 80 * s, base_y)


def rug(cx, cy, rx, ry, color="#3b3550") -> str:
    return (f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{color}" opacity="0.9"/>'
            f'<ellipse cx="{cx}" cy="{cy}" rx="{rx-18}" ry="{ry-8}" fill="none" stroke="#7d6f9e" stroke-opacity="0.35" stroke-width="3"/>')


def nightstand(x=770, y=610, w=110) -> tuple[str, tuple]:
    s = (soft_shadow(x + w / 2, y + 125, 80, 14) +
         f'<polygon points="{P([(x+8,y),(x+w-8,y),(x+w,y+16),(x,y+16)])}" fill="#8a6a50"/>'
         f'<rect x="{x}" y="{y+16}" width="{w}" height="104" fill="#5b412f"/>'
         f'<rect x="{x+8}" y="{y+30}" width="{w-16}" height="38" rx="3" fill="#4a3526"/>'
         f'<rect x="{x+8}" y="{y+74}" width="{w-16}" height="38" rx="3" fill="#4a3526"/>'
         f'<rect x="{x+w/2-12}" y="{y+46}" width="24" height="4" rx="2" fill="#c5a27a"/>')
    return s, (x, y, x + w, y + 120)


def sofa(x1=360, x2=1240, y=560) -> tuple[str, tuple]:
    s = [soft_shadow((x1 + x2) / 2, y + 170, (x2 - x1) * 0.55, 30)]
    s.append(f'<rect x="{x1+40}" y="{y-110}" width="{x2-x1-80}" height="140" rx="34" fill="#3b4a6b"/>')
    s.append(f'<rect x="{x1}" y="{y-40}" width="90" height="190" rx="36" fill="#34425f"/>')
    s.append(f'<rect x="{x2-90}" y="{y-40}" width="90" height="190" rx="36" fill="#34425f"/>')
    s.append(f'<rect x="{x1+70}" y="{y+10}" width="{x2-x1-140}" height="70" rx="20" fill="#475a80"/>')
    s.append(f'<line x1="{(x1+x2)/2}" y1="{y+14}" x2="{(x1+x2)/2}" y2="{y+78}" stroke="#2c3854" stroke-width="4"/>')
    s.append(f'<rect x="{x1+70}" y="{y+78}" width="{x2-x1-140}" height="66" rx="10" fill="#2e3a55"/>')
    s.append(f'<rect x="{x1+110}" y="{y-80}" width="140" height="90" rx="26" fill="#c9965a" transform="rotate(-8 {x1+180} {y-35})"/>')
    s.append(f'<rect x="{x2-250}" y="{y-80}" width="140" height="90" rx="26" fill="#8e7cc3" transform="rotate(7 {x2-180} {y-35})"/>')
    return "".join(s), (x1, y - 110, x2, y + 150)


def coffee_table(cx=800, y=770, w=420) -> tuple[str, tuple]:
    x1, x2 = cx - w / 2, cx + w / 2
    s = (soft_shadow(cx, y + 80, w * 0.6, 22) +
         f'<polygon points="{P([(x1+30,y),(x2-30,y),(x2,y+44),(x1,y+44)])}" fill="#6f523c"/>'
         f'<rect x="{x1}" y="{y+44}" width="{w}" height="16" fill="#4a3526"/>'
         f'<rect x="{x1+20}" y="{y+60}" width="12" height="60" fill="#2b2019"/>'
         f'<rect x="{x2-32}" y="{y+60}" width="12" height="60" fill="#2b2019"/>')
    return s, (x1, y, x2, y + 120)


def tv_console(cx=800, y=500, w=520) -> tuple[str, tuple, tuple]:
    x1 = cx - w / 2
    tv = (f'<rect x="{cx-230}" y="{y-250}" width="460" height="250" rx="8" fill="#07090e"/>'
          f'<rect x="{cx-222}" y="{y-242}" width="444" height="234" rx="4" fill="url(#screen)" opacity="0.55"/>'
          f'<path d="M{cx-222},{y-80} C{cx-100},{y-200} {cx+40},{y-40} {cx+222},{y-170} L{cx+222},{y-8} L{cx-222},{y-8}Z" fill="#0a1328" opacity="0.6"/>')
    con = (f'<rect x="{x1}" y="{y+10}" width="{w}" height="60" rx="6" fill="#2a2320"/>'
           f'<rect x="{x1+10}" y="{y+20}" width="{w/2-15}" height="40" rx="4" fill="#332a25"/>'
           f'<rect x="{cx+5}" y="{y+20}" width="{w/2-15}" height="40" rx="4" fill="#332a25"/>')
    return tv + con, (cx - 230, y - 250, cx + 230, y), (x1, y + 10, x1 + w, y + 70)


# ----------------------------------------------------------------- belongings
def headphones(x, y, s=1.0, rot=0) -> Drawn:
    w, h = 120 * s, 74 * s
    g = (f'<g transform="rotate({rot} {x} {y-h/2})">'
         + soft_shadow(x, y + 2 * s, w * 0.55, 12 * s, 0.9) +
         f'<path d="M{x-w*0.40},{y-h*0.30} C{x-w*0.42},{y-h*1.05} {x+w*0.42},{y-h*1.05} {x+w*0.40},{y-h*0.30}" stroke="#14161b" stroke-width="{11*s}" fill="none" stroke-linecap="round"/>'
         f'<path d="M{x-w*0.36},{y-h*0.42} C{x-w*0.36},{y-h*0.95} {x+w*0.36},{y-h*0.95} {x+w*0.36},{y-h*0.42}" stroke="#3b4150" stroke-width="{3*s}" fill="none" opacity="0.8"/>'
         f'<ellipse cx="{x-w*0.36}" cy="{y-h*0.22}" rx="{w*0.15}" ry="{h*0.27}" fill="#0f1115"/>'
         f'<ellipse cx="{x+w*0.36}" cy="{y-h*0.22}" rx="{w*0.15}" ry="{h*0.27}" fill="#0f1115"/>'
         f'<ellipse cx="{x-w*0.33}" cy="{y-h*0.27}" rx="{w*0.09}" ry="{h*0.17}" fill="#2a2e38"/>'
         f'<ellipse cx="{x+w*0.39}" cy="{y-h*0.27}" rx="{w*0.09}" ry="{h*0.17}" fill="#2a2e38"/>'
         f'<ellipse cx="{x-w*0.40}" cy="{y-h*0.34}" rx="{w*0.03}" ry="{h*0.06}" fill="#8892a6" opacity="0.6"/>'
         '</g>')
    return Drawn(g, (x - w * 0.53, y - h * 0.86, x + w * 0.53, y + 4 * s))


def wallet(x, y, s=1.0, color="#2457b8") -> Drawn:
    w, h = 84 * s, 50 * s
    g = (soft_shadow(x, y, w * 0.6, 8 * s, 0.9) +
         f'<polygon points="{P([(x-w/2+8*s,y-h),(x+w/2,y-h+4*s),(x+w/2-6*s,y),(x-w/2,y-4*s)])}" fill="{color}"/>'
         f'<polygon points="{P([(x-w/2+14*s,y-h+6*s),(x+w/2-6*s,y-h+9*s),(x+w/2-11*s,y-6*s),(x-w/2+6*s,y-9*s)])}" fill="none" stroke="#9fc0ff" stroke-opacity="0.55" stroke-dasharray="{3*s} {3*s}" stroke-width="{1.5*s}"/>'
         f'<rect x="{x+w*0.12}" y="{y-h*0.62}" width="{w*0.28}" height="{h*0.22}" rx="{3*s}" fill="#1a3f86"/>')
    return Drawn(g, (x - w / 2, y - h, x + w / 2, y + 2 * s))


def keys(x, y, s=1.0) -> Drawn:
    def key(ax, ay, ang, col):
        return (f'<g transform="rotate({ang} {ax} {ay})"><circle cx="{ax}" cy="{ay}" r="{10*s}" fill="{col}"/>'
                f'<circle cx="{ax}" cy="{ay}" r="{3.5*s}" fill="#1a1d24"/>'
                f'<rect x="{ax+8*s}" y="{ay-3*s}" width="{34*s}" height="{6*s}" fill="{col}"/>'
                f'<path d="M{ax+30*s},{ay+3*s} l{3*s},{5*s} l{3*s},-{5*s} l{3*s},{5*s} l{3*s},-{5*s}" fill="{col}" stroke="{col}" stroke-width="{2*s}"/></g>')
    g = (soft_shadow(x, y, 40 * s, 7 * s, 0.8) +
         f'<circle cx="{x-14*s}" cy="{y-16*s}" r="{11*s}" fill="none" stroke="url(#metal)" stroke-width="{3*s}"/>'
         + key(x - 6 * s, y - 12 * s, 18, "#d8dde4") + key(x - 10 * s, y - 8 * s, -24, "#d4b46a") +
         f'<rect x="{x-38*s}" y="{y-24*s}" width="{16*s}" height="{20*s}" rx="{5*s}" fill="#c0392b"/>')
    return Drawn(g, (x - 40 * s, y - 34 * s, x + 40 * s, y + 6 * s))


def bottle(x, y, s=1.0, color="#1fb5a8") -> Drawn:
    w, h = 34 * s, 120 * s
    g = (soft_shadow(x, y, w, 6 * s, 0.9) +
         f'<rect x="{x-w/2}" y="{y-h+22*s}" width="{w}" height="{h-22*s}" rx="{10*s}" fill="{color}"/>'
         f'<rect x="{x-w/2+5*s}" y="{y-h+30*s}" width="{5*s}" height="{h-46*s}" rx="{2*s}" fill="#ffffff" opacity="0.35"/>'
         f'<rect x="{x-w*0.36}" y="{y-h}" width="{w*0.72}" height="{24*s}" rx="{5*s}" fill="#1b1f27"/>'
         f'<rect x="{x-w/2}" y="{y-h*0.45}" width="{w}" height="{14*s}" fill="#0f6e66" opacity="0.6"/>')
    return Drawn(g, (x - w / 2, y - h, x + w / 2, y))


def phone(x, y, s=1.0, rot=-12) -> Drawn:
    w, h = 44 * s, 86 * s
    g = (f'<g transform="rotate({rot} {x} {y-h/2})">' + soft_shadow(x, y - h / 2, w * 0.7, h * 0.55, 0.7) +
         f'<rect x="{x-w/2}" y="{y-h}" width="{w}" height="{h}" rx="{8*s}" fill="#111318"/>'
         f'<rect x="{x-w/2+3*s}" y="{y-h+3*s}" width="{w-6*s}" height="{h-6*s}" rx="{6*s}" fill="#1d2433"/>'
         f'<path d="M{x-w/2+3*s},{y-h+20*s} L{x+w/2-3*s},{y-h+3*s} L{x+w/2-3*s},{y-h+26*s}Z" fill="#fff" opacity="0.08"/></g>')
    return Drawn(g, (x - h * 0.42, y - h * 1.02, x + h * 0.42, y + 6 * s))


def glasses(x, y, s=1.0) -> Drawn:
    g = (soft_shadow(x, y, 50 * s, 6 * s, 0.7) +
         f'<ellipse cx="{x-22*s}" cy="{y-12*s}" rx="{19*s}" ry="{13*s}" fill="#9cc7ff" fill-opacity="0.18" stroke="#1a1c22" stroke-width="{4*s}"/>'
         f'<ellipse cx="{x+22*s}" cy="{y-12*s}" rx="{19*s}" ry="{13*s}" fill="#9cc7ff" fill-opacity="0.18" stroke="#1a1c22" stroke-width="{4*s}"/>'
         f'<path d="M{x-4*s},{y-14*s} q{4*s},-{5*s} {8*s},0" stroke="#1a1c22" stroke-width="{3*s}" fill="none"/>'
         f'<path d="M{x-41*s},{y-14*s} l-{12*s},-{10*s} M{x+41*s},{y-14*s} l{12*s},-{10*s}" stroke="#1a1c22" stroke-width="{3*s}"/>')
    return Drawn(g, (x - 54 * s, y - 28 * s, x + 54 * s, y + 3 * s))


def mug(x, y, s=1.0, color="#e9e4da") -> Drawn:
    g = (soft_shadow(x, y, 30 * s, 5 * s, 0.9) +
         f'<path d="M{x+18*s},{y-40*s} q{18*s},{2*s} {14*s},{16*s} q-{3*s},{10*s} -{14*s},{10*s}" stroke="{color}" stroke-width="{6*s}" fill="none"/>'
         f'<rect x="{x-22*s}" y="{y-52*s}" width="{42*s}" height="{52*s}" rx="{6*s}" fill="{color}"/>'
         f'<ellipse cx="{x-1*s}" cy="{y-52*s}" rx="{21*s}" ry="{5*s}" fill="#3a2a20"/>')
    return Drawn(g, (x - 22 * s, y - 56 * s, x + 36 * s, y + 2 * s))


def remote(x, y, s=1.0, rot=20) -> Drawn:
    w, h = 26 * s, 92 * s
    g = (f'<g transform="rotate({rot} {x} {y-h/2})">' + soft_shadow(x, y - h / 2, w, h * 0.5, 0.6) +
         f'<rect x="{x-w/2}" y="{y-h}" width="{w}" height="{h}" rx="{9*s}" fill="#22252c"/>'
         f'<circle cx="{x}" cy="{y-h+14*s}" r="{4*s}" fill="#d9534f"/>'
         + "".join(f'<circle cx="{x+dx*s}" cy="{y-h+(32+dy)*s}" r="{2.6*s}" fill="#6b7280"/>'
                   for dx in (-6, 0, 6) for dy in (0, 10, 20, 30)) + '</g>')
    return Drawn(g, (x - h * 0.36, y - h * 1.0, x + h * 0.36, y + 4 * s))


def laptop(x, y, s=1.0) -> Drawn:
    w = 200 * s
    g = (soft_shadow(x, y, w * 0.6, 10 * s, 0.9) +
         f'<polygon points="{P([(x-w*0.42,y-120*s),(x+w*0.42,y-120*s),(x+w*0.40,y-20*s),(x-w*0.40,y-20*s)])}" fill="#2a2e36"/>'
         f'<polygon points="{P([(x-w*0.39,y-114*s),(x+w*0.39,y-114*s),(x+w*0.37,y-25*s),(x-w*0.37,y-25*s)])}" fill="url(#screen)" opacity="0.7"/>'
         f'<polygon points="{P([(x-w*0.40,y-20*s),(x+w*0.40,y-20*s),(x+w*0.5,y),(x-w*0.5,y)])}" fill="#b9bec7"/>'
         f'<polygon points="{P([(x-w*0.33,y-16*s),(x+w*0.33,y-16*s),(x+w*0.38,y-5*s),(x-w*0.38,y-5*s)])}" fill="#8c929c"/>')
    return Drawn(g, (x - w * 0.5, y - 120 * s, x + w * 0.5, y + 2 * s))


def book(x, y, s=1.0, color="#8a3b3b", rot=-6) -> Drawn:
    w, h = 110 * s, 26 * s
    g = (f'<g transform="rotate({rot} {x} {y})">' + soft_shadow(x, y, w * 0.6, 6 * s, 0.8) +
         f'<rect x="{x-w/2}" y="{y-h}" width="{w}" height="{h*0.6}" rx="{3*s}" fill="{color}"/>'
         f'<rect x="{x-w/2+4*s}" y="{y-h*0.4}" width="{w-8*s}" height="{h*0.35}" fill="#efe9dc"/>'
         f'<rect x="{x-w/2}" y="{y-h*0.08}" width="{w}" height="{h*0.12}" fill="{color}"/></g>')
    return Drawn(g, (x - w / 2 - 4, y - h - 6 * s, x + w / 2 + 4, y + 6 * s))


def charger(x, y, s=1.0) -> Drawn:
    g = (soft_shadow(x, y, 40 * s, 6 * s, 0.8) +
         f'<rect x="{x-24*s}" y="{y-30*s}" width="{48*s}" height="{30*s}" rx="{6*s}" fill="#eef0f3"/>'
         f'<path d="M{x+24*s},{y-14*s} C{x+70*s},{y-14*s} {x+40*s},{y+10*s} {x+90*s},{y-4*s}" stroke="#e6e8ec" stroke-width="{4*s}" fill="none"/>')
    return Drawn(g, (x - 24 * s, y - 32 * s, x + 92 * s, y + 4 * s))


def backpack(x, y, s=1.0) -> Drawn:
    w, h = 110 * s, 150 * s
    g = (soft_shadow(x, y, w * 0.6, 10 * s) +
         f'<rect x="{x-w/2}" y="{y-h}" width="{w}" height="{h}" rx="{30*s}" fill="#556b2f"/>'
         f'<rect x="{x-w*0.36}" y="{y-h*0.52}" width="{w*0.72}" height="{h*0.42}" rx="{14*s}" fill="#4a5f28"/>'
         f'<path d="M{x-w*0.25},{y-h} q{w*0.25},-{30*s} {w*0.5},0" stroke="#2f3b19" stroke-width="{7*s}" fill="none"/>')
    return Drawn(g, (x - w / 2, y - h - 12 * s, x + w / 2, y))


def _overlay(caption: str) -> str:
    return (f'<rect width="{W}" height="{H}" fill="url(#vignette)"/>'
            f'<rect width="{W}" height="{H}" filter="url(#grain)" opacity="0.6"/>'
            f'<g font-family="Consolas, monospace" font-size="17" fill="#e6edf7">'
            f'<rect x="{W - 24 - (11*len(caption)+230)}" y="{H - 58}" width="{11*len(caption)+230}" height="36" rx="8" fill="#000" fill-opacity="0.55"/>'
            f'<circle cx="{W - (11*len(caption)+230)}" cy="{H - 40}" r="6" fill="#f5a524"/>'
            f'<text x="{W - (11*len(caption)+230) + 14}" y="{H - 34}" letter-spacing="1">DEMO ILLUSTRATION · {caption}</text></g>')


def reference_card(draw, label: str, bg="#d9dee8", **kw) -> str:
    """Close-up 'reference photo' illustration for a registered demo object."""
    scale = {"keys": 5.2, "glasses": 4.6, "wallet": 4.4, "charger": 3.8, "bottle": 3.0}.get(draw.__name__, 3.4)
    y = 500 if draw.__name__ == "bottle" else 400
    d: Drawn = draw(400 if draw.__name__ != "charger" else 330, y, scale, **kw)
    defs = SVG_HEAD.split("<defs>", 1)[1].split("</defs>", 1)[0]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600"><defs>{defs}</defs>'
            f'<rect width="800" height="600" fill="{bg}"/><ellipse cx="400" cy="600" rx="560" ry="170" fill="#c3c9d6"/>'
            + d.svg +
            f'<g font-family="Consolas, monospace" font-size="17" fill="#1b2130"><rect x="18" y="548" width="{11*len(label)+200}" height="34" rx="8" fill="#fff" fill-opacity="0.7"/>'
            f'<text x="32" y="571">DEMO REFERENCE · {label}</text></g></svg>')
