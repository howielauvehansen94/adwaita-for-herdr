#!/usr/bin/env python3
"""Write themes/Adwaita-Bifrost-<Accent>-{Light,Dark}.json for Herdr (shown as "Adwaita Bifrost
Teal Light", and so on).

Herdr theme files take literal #rrggbb only. The script flattens each translucent
colour onto the surface below it.

Sources:
- Interface colours: Intility Bifrost design tokens (base, base-c, theme, status).
- Terminal ANSI colours: Ptyxis' default "GNOME" palette, with black set to the Bifrost surfaces.

Usage: scripts/palette.py [accent ...]   # no argument: teal, purple, pink and yellow. Or any accent names and #rrggbb.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

PTYXIS = {
    "light": {
        "background": "#ffffff", "foreground": "#071627",
        "ansi": ["#071627", "#c01c28", "#26a269", "#a2734c", "#12488b", "#a347ba", "#2aa1b3", "#cfcfcf",
                 "#5d5d5d", "#f66151", "#33d17a", "#e9ad0c", "#2a7bde", "#c061cb", "#33c7de", "#ffffff"],
    },
    "dark": {
        "background": "#071627", "foreground": "#f3f3f6",
        "ansi": ["#1a2b3c", "#c01c28", "#2ec27e", "#f5c211", "#1e78e4", "#9841bb", "#0ab9dc", "#c0bfbc",
                 "#5e5c64", "#ed333b", "#57e389", "#f8e45c", "#51a1ff", "#c061cb", "#4fd2fd", "#f6f5f4"],
    },
}

BIFROST = {
    "light": dict(view="#ffffff", sidebar="#f3f3f6", secondary_sidebar="#f9f9fa",
                  popover="#ffffff", card="#ffffff", border="#d9dbde", shade="#071627", shade_alpha=0.08,
                  text="#071627", muted="#565776", dim_alpha=0.62, idle="#8c8c97",
                  working="#631cce", success="#007a4b", warning="#99620a"),
    "dark": dict(view="#071627", sidebar="#1a2b3c", secondary_sidebar="#0f2133",
                 popover="#243242", card="#243242", border="#283848", shade="#071627", shade_alpha=0.60,
                 text="#f3f3f6", muted="#8a98a8", dim_alpha=0.58, idle="#636a79",
                 working="#ad8aff", success="#00f597", warning="#ffdb70"),
}

ACCENTS = {
    "teal": {"light": dict(accent="#007375", on="#d8fdf8"),
             "dark": dict(accent="#0df2d7", on="#003c42")},
    "purple": {"light": dict(accent="#631cce", on="#dfd1ff"),
               "dark": dict(accent="#ad8aff", on="#2b1e62")},
    "pink": {"light": dict(accent="#bb006d", on="#ffd3ee"),
             "dark": dict(accent="#ff6cc5", on="#590d44")},
    "yellow": {"light": dict(accent="#9a640a", on="#fff5c8"),
               "dark": dict(accent="#ffda6e", on="#4c3200")},
}


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def hexc(c):
    return "#" + "".join(f"{round(max(0, min(1, v)) * 255):02x}" for v in c)


def mix(fg, alpha, bg):
    """fg at alpha over an opaque bg."""
    f, b = rgb(fg), rgb(bg)
    return hexc(tuple(fv * alpha + bv * (1 - alpha) for fv, bv in zip(f, b)))


def to_oklab(c):
    r, g, b = (_lin(v) for v in c)
    l_ = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m_ = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s_ = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
            1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
            0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_)


def from_oklab(lab):
    L, a, b = lab
    l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return tuple(_gam(v) for v in (
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_))


def _lin(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def _gam(v):
    return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055


def standalone(accent, mode):
    L, a, b = to_oklab(rgb(accent))
    L = min(L, 0.5) if mode == "light" else max(L, 0.85)
    return hexc(from_oklab((L, a, b)))


HEX = re.compile(r"#[0-9a-fA-F]{6}")


def contrast(a, b):
    def lum(h):
        v = [int(h.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        v = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def text_on(fill):
    return max(("#000000", "#ffffff"), key=lambda t: contrast(t, fill))


def resolve_accent(name, mode, terminal_background):
    name = name.lower()
    if name in ACCENTS:
        a = ACCENTS[name][mode]
        return dict(a, solid=a["accent"], on_solid=a["on"], fade=mix(a["accent"], 0.30, terminal_background))
    if not HEX.fullmatch(name):
        raise SystemExit(f"unknown accent {name!r}: use {', '.join(ACCENTS)} or #rrggbb")
    shade = standalone(name, mode)
    return dict(accent=shade, solid=name, on=text_on(shade), on_solid=text_on(name),
                fade=mix(name, 0.30, terminal_background))


def theme(mode, accent_name):
    s, p = BIFROST[mode], PTYXIS[mode]
    a = resolve_accent(accent_name, mode, p["background"])
    chrome = s["sidebar"]
    colors = {
        "canvas": s["view"],
        "surface": s["view"],
        "chrome": chrome,
        "popover": s["popover"],
        "raised": s["card"],
        "hover": mix(s["text"], 0.07, chrome),
        "selected": mix(s["text"], 0.10, chrome),
        "border": s["border"],
        "input": mix(s["text"], 0.06, s["view"]),
        "foreground": s["text"],
        "muted": s["muted"],
        "dim": mix(s["text"], s["dim_alpha"], s["view"]),
        "accent": a["accent"],
        "accent_foreground": a["on"],
        "solid": a["solid"],
        "solid_foreground": a["on_solid"],
        "selection": a["fade"],
        "sidebar_border": mix(s["shade"], s["shade_alpha"], chrome),
        "secondary_sidebar": s["secondary_sidebar"],
        "secondary_sidebar_border": mix(s["shade"], s["shade_alpha"], s["secondary_sidebar"]),
        "working": s["working"],
        "blocked": s["warning"],
        "done": s["success"],
        "idle": s["idle"],
        "unknown": s["idle"],
    }
    return {"background": p["background"], "foreground": p["foreground"], "selection": a["fade"],
            "cursor": p["foreground"], "ansi": p["ansi"], "colors": colors}


def accent_label(name):
    name = name.lower()
    return name.capitalize() if name in ACCENTS else name.lstrip("#")


def theme_id(name, mode):
    return f"Adwaita-Bifrost-{accent_label(name)}-{mode.capitalize()}"


def main():
    for name in sys.argv[1:] or ACCENTS:
        for mode in ("light", "dark"):
            body = json.dumps(theme(mode, name), indent=2) + "\n"
            out = ROOT / "themes" / f"{theme_id(name, mode)}.json"
            out.write_text(body)
            print(out)


if __name__ == "__main__":
    main()
