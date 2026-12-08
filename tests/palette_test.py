#!/usr/bin/env python3
"""Test scripts/palette.py's accent handling and theme output.

Run with: python3 tests/palette_test.py
"""
import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import palette

HEX = re.compile(r"#[0-9a-f]{6}")
MODES = ("light", "dark")
PRESETS = ("teal", "purple", "pink", "yellow")
HEX_EXAMPLES = ("#ffda6e", "#336699", "#3584e4", "#757575")
COLOR_KEYS = ("canvas", "surface", "chrome", "popover", "raised", "hover", "selected", "border",
              "input", "foreground", "muted", "dim", "accent", "accent_foreground", "solid",
              "solid_foreground", "selection", "sidebar_border", "secondary_sidebar",
              "secondary_sidebar_border", "working", "blocked", "done", "idle", "unknown")


def contrast(a, b):
    return palette.contrast(a, b)


class PaletteTest(unittest.TestCase):
    def test_themes_hold_only_hex_values(self):
        for mode in MODES:
            t = palette.theme(mode, "teal")
            self.assertEqual(list(t), ["background", "foreground", "selection", "cursor", "ansi", "colors"])
            self.assertEqual(len(t["ansi"]), 16)
            self.assertEqual(list(t["colors"]), list(COLOR_KEYS))
            for v in [t["background"], t["foreground"], t["selection"], t["cursor"], *t["ansi"], *t["colors"].values()]:
                self.assertRegex(v, HEX)

    def test_selection_is_the_same_in_both_slots(self):
        for mode in MODES:
            t = palette.theme(mode, "teal")
            self.assertEqual(t["selection"], t["colors"]["selection"])

    def test_every_preset_and_a_raw_hex_resolve(self):
        for name in (*PRESETS, "#336699"):
            for mode in MODES:
                c = palette.theme(mode, name)["colors"]
                self.assertRegex(c["solid"], HEX)
                self.assertNotEqual(c["accent"], c["foreground"])
        for mode in MODES:
            self.assertEqual(palette.theme(mode, "#336699")["colors"]["solid"], "#336699")

    def test_accent_names_are_case_insensitive(self):
        for mode in MODES:
            self.assertEqual(palette.theme(mode, "TEAL"), palette.theme(mode, "teal"))
            self.assertEqual(palette.theme(mode, "Purple"), palette.theme(mode, "purple"))

    def test_unknown_accent_fails_with_the_valid_names(self):
        with self.assertRaises(SystemExit) as ctx:
            palette.resolve_accent("nonsense", "light", "#ffffff")
        self.assertIn("teal, purple, pink, yellow", str(ctx.exception))

    def test_text_and_caption_greys_meet_contrast_on_their_surfaces(self):
        for mode in MODES:
            c = palette.theme(mode, "teal")["colors"]
            bg = "#ffffff" if mode == "light" else "#071627"
            chrome = c["chrome"]
            self.assertGreaterEqual(contrast(c["foreground"], bg), 7)
            self.assertGreaterEqual(contrast(c["muted"], bg), 4.5)
            self.assertGreaterEqual(contrast(c["dim"], bg), 4.5)
            self.assertGreaterEqual(contrast(c["dim"], chrome), 4.5)

    def test_dim_stays_between_muted_and_the_contrast_floor(self):
        for mode in MODES:
            c = palette.theme(mode, "teal")["colors"]
            bg = "#ffffff" if mode == "light" else "#071627"
            self.assertLess(contrast(c["dim"], bg), contrast(c["muted"], bg))
            self.assertGreaterEqual(contrast(c["dim"], bg), 4.5)

    def test_foregrounds_are_readable_on_their_fills(self):
        for name in (*PRESETS, *HEX_EXAMPLES):
            for mode in MODES:
                c = palette.theme(mode, name)["colors"]
                self.assertGreaterEqual(contrast(c["accent_foreground"], c["accent"]), 4.5)
                self.assertGreaterEqual(contrast(c["solid_foreground"], c["solid"]), 4.5)

    def test_agent_statuses_stay_distinct(self):
        for name in (*PRESETS, "#336699"):
            for mode in MODES:
                c = palette.theme(mode, name)["colors"]
                self.assertNotEqual(c["working"], c["done"])
                self.assertNotEqual(c["working"], c["blocked"])

    def test_theme_ids_name_the_accent_and_the_mode(self):
        self.assertEqual(palette.theme_id("teal", "light"), "Adwaita-Bifrost-Teal-Light")
        self.assertEqual(palette.theme_id("PURPLE", "dark"), "Adwaita-Bifrost-Purple-Dark")
        self.assertEqual(palette.theme_id("#336699", "dark"), "Adwaita-Bifrost-336699-Dark")
        self.assertEqual(palette.theme_id("#ABCDEF", "light"), "Adwaita-Bifrost-abcdef-Light")

    def test_committed_themes_match_the_generator(self):
        root = Path(__file__).resolve().parent.parent
        for name in PRESETS:
            for mode in MODES:
                path = root / "themes" / f"{palette.theme_id(name, mode)}.json"
                self.assertEqual(json.loads(path.read_text()), palette.theme(mode, name))

    def test_dark_raised_differs_from_the_chrome_it_sits_on(self):
        c = palette.theme("dark", "teal")["colors"]
        self.assertNotEqual(c["raised"], c["chrome"])
        self.assertNotEqual(c["raised"], c["surface"])


if __name__ == "__main__":
    unittest.main()
