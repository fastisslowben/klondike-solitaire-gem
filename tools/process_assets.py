#!/usr/bin/env python3
"""
Asset processing & optical calibration pipeline for Classic Klondike Solitaire.
Processes generated raw images into normalized, web-optimized, alpha-matted assets
and verifies WCAG optical contrast & file size budgets per Dual Specifications.
"""
import colorsys
import json
import math
import os
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

RAW_DIR = Path("/Users/benben/Library/Application Support/orca/agy-sessions/bfd0f9233dd5643ebcb9e1221888d920/brain/7751a7fd-4ed6-413c-8cae-b0feacbb9285")
OUT_DIR = Path("/Users/benben/orca/workspaces/klondike-solitaire/feat-gem-solitaire/assets")

def latest_raw(prefix):
    matches = sorted(RAW_DIR.glob(f"{prefix}*.jpg"))
    if not matches:
        raise FileNotFoundError(f"No raw image matching {prefix}*.jpg in {RAW_DIR}")
    return matches[-1]

def srgb_to_lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def region_rel_luminance(img_rgb, box):
    crop = img_rgb.crop(box).resize((64, 64), Image.Resampling.BILINEAR)
    px = list(crop.getdata())
    total = 0.0
    for r, g, b in px:
        total += 0.2126 * srgb_to_lin(r) + 0.7152 * srgb_to_lin(g) + 0.0722 * srgb_to_lin(b)
    return total / len(px)

def contrast_ratio(l1, l2):
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)

def crop_to_aspect(img, target_w, target_h):
    w, h = img.size
    target_ratio = target_w / target_h
    cur_ratio = w / h
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = (w - new_w) // 2
        img = img.crop((left, 0, left + new_w, h))
    else:
        new_h = int(round(w / target_ratio))
        top = (h - new_h) // 2
        img = img.crop((0, top, w, top + new_h))
    return img.resize((target_w, target_h), Image.Resampling.LANCZOS)

def round_corners_rgba(img_rgba, radius):
    w, h = img_rgba.size
    scale = 4
    mask = Image.new("L", (w * scale, h * scale), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle([0, 0, w * scale - 1, h * scale - 1], radius=radius * scale, fill=255)
    mask = mask.resize((w, h), Image.Resampling.LANCZOS)
    out = img_rgba.copy()
    existing_a = out.getchannel("A")
    combined_a = Image.composite(existing_a, Image.new("L", (w, h), 0), mask)
    out.putalpha(combined_a)
    return out

def remove_white_bg(img_rgb, threshold=236, feather=24):
    """Flood-fill connected white background from image corners/edges with smooth anti-aliased edge feather."""
    rgba = img_rgb.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    visited = [[False] * w for _ in range(h)]
    bg_mask = [[False] * w for _ in range(h)]
    q = deque()

    def is_near_white(r, g, b):
        # High brightness & low saturation
        mn = min(r, g, b)
        mx = max(r, g, b)
        return mn >= threshold and (mx - mn) <= 28

    # Seed from all 4 borders
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_near_white(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                bg_mask[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_near_white(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                bg_mask[y][x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_near_white(r, g, b):
                    visited[ny][nx] = True
                    bg_mask[ny][nx] = True
                    q.append((nx, ny))

    # Build alpha channel with 2-pixel soft matte along foreground boundary
    for y in range(h):
        for x in range(w):
            if bg_mask[y][x]:
                px[x, y] = (255, 255, 255, 0)
            else:
                # Check if adjacent to background for subtle edge de-fringing
                near_bg = False
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and bg_mask[ny][nx]:
                        near_bg = True
                        break
                if near_bg:
                    r, g, b, _ = px[x, y]
                    lum = (r + g + b) / 3.0
                    sat = max(r, g, b) - min(r, g, b)
                    if lum > (threshold - feather) and sat < 35:
                        alpha = int(max(0, min(255, (threshold - lum) / float(feather) * 255)))
                        px[x, y] = (r, g, b, alpha)

    # Trim transparent bounds and center on square canvas
    bbox = rgba.getbbox()
    if bbox:
        cropped = rgba.crop(bbox)
        cw, ch = cropped.size
        side = int(max(cw, ch) * 1.12)
        canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        canvas.paste(cropped, ((side - cw) // 2, (side - ch) // 2), cropped)
        return canvas
    return rgba

def remove_paper_bg_court(img_rgb):
    """Fade uniform #EDEDED paper background to transparent for seamless court portraits."""
    rgba = img_rgb.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    # Sample corner average paper color
    corners = [px[4, 4], px[w - 5, 4], px[4, h - 5], px[w - 5, h - 5]]
    bg_r = sum(c[0] for c in corners) / 4.0
    bg_g = sum(c[1] for c in corners) / 4.0
    bg_b = sum(c[2] for c in corners) / 4.0

    visited = [[False] * w for _ in range(h)]
    bg_mask = [[False] * w for _ in range(h)]
    q = deque()

    def is_paper(r, g, b):
        dist = math.sqrt((r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2)
        return dist < 24

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_paper(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                bg_mask[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_paper(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                bg_mask[y][x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_paper(r, g, b):
                    visited[ny][nx] = True
                    bg_mask[ny][nx] = True
                    q.append((nx, ny))

    for y in range(h):
        for x in range(w):
            if bg_mask[y][x]:
                px[x, y] = (237, 237, 237, 0)

    bbox = rgba.getbbox()
    if bbox:
        cropped = rgba.crop(bbox)
        # Fit nicely inside 200x260 canvas with subtle padding
        target_w, target_h = 200, 260
        cropped.thumbnail((target_w - 8, target_h - 8), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        canvas.paste(cropped, ((target_w - cropped.width) // 2, (target_h - cropped.height) // 2), cropped)
        return canvas
    return rgba.resize((200, 260), Image.Resampling.LANCZOS)

def recolor_gift_box(img_rgba, target_hue_deg, sat_mult=1.0, val_mult=1.0, shift_ribbon_hue=None):
    """Shift only the emerald green box shell to jewel hues while preserving golden ribbon metallic tones."""
    out = img_rgba.copy()
    w, h = out.size
    px = out.load()
    target_h = target_hue_deg / 360.0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            hh, ss, vv = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            deg = hh * 360.0
            # Green box body range (~85..195 deg)
            if 85 <= deg <= 195 and ss > 0.16:
                new_s = min(1.0, ss * sat_mult)
                new_v = min(1.0, vv * val_mult)
                nr, ng, nb = colorsys.hsv_to_rgb(target_h, new_s, new_v)
                px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
            elif shift_ribbon_hue is not None and 20 <= deg <= 70 and ss > 0.22:
                # Optional ribbon recolor (e.g., royal crimson ribbon on gold box)
                nr, ng, nb = colorsys.hsv_to_rgb(shift_ribbon_hue / 360.0, min(1.0, ss * 1.15), min(1.0, vv * 0.92))
                px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
    return out

def process_backgrounds(manifest):
    bg_specs = [
        ("bg_classic_green", "bg_classic_green_v2", 0.080),
        ("bg_midnight_indigo", "bg_midnight_indigo", 0.055),
        ("bg_royal_plum", "bg_royal_plum", 0.050),
        ("bg_sakura_zen", "bg_sakura_zen", 0.060),
    ]
    PAPER_L = 0.847  # #EDEDED
    WHITE_L = 1.000  # #FFFFFF

    for out_name, raw_prefix, target_center_l in bg_specs:
        raw_path = latest_raw(raw_prefix)
        img = Image.open(raw_path).convert("RGB")
        img = crop_to_aspect(img, 750, 1624)
        # Gentle low-frequency softening so center never competes with cards
        img = img.filter(ImageFilter.GaussianBlur(radius=1.0))

        # Calibrate overall exposure so center CR vs #EDEDED >= 6.9:1 (meaning center L <= 0.080)
        for _ in range(12):
            c_lum = region_rel_luminance(img, (120, 420, 630, 1200))
            if c_lum <= target_center_l:
                break
            factor = max(0.75, math.sqrt(target_center_l / max(c_lum, 1e-4)))
            img = ImageEnhance.Brightness(img).enhance(factor)

        # Apply smooth top 24% & bottom 14% dark vignette for crisp white HUD readability (L <= 0.14)
        w, h = img.size
        overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        top_band = int(h * 0.24)
        for y in range(top_band):
            t = 1.0 - (y / float(top_band))
            alpha = int(round((t ** 1.6) * 115))
            od.line([(0, y), (w, y)], fill=(4, 10, 8, alpha))
        bot_band = int(h * 0.14)
        for i in range(bot_band):
            y = h - 1 - i
            t = 1.0 - (i / float(bot_band))
            alpha = int(round((t ** 1.5) * 100))
            od.line([(0, y), (w, y)], fill=(4, 10, 8, alpha))
        img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")

        # Measure final optical metrics
        top_l = region_rel_luminance(img, (0, 0, w, int(h * 0.18)))
        center_l = region_rel_luminance(img, (120, 420, 630, 1200))
        cr_card = contrast_ratio(PAPER_L, center_l)
        cr_hud = contrast_ratio(WHITE_L, top_l)

        assert top_l <= 0.14, f"{out_name} top_l={top_l:.4f} exceeds 0.14!"
        assert cr_card >= 6.9, f"{out_name} cr_card={cr_card:.2f} below 6.9!"

        out_path = OUT_DIR / "bg" / f"{out_name}.webp"
        img.save(out_path, "WEBP", quality=84, method=6)
        manifest["backgrounds"].append({
            "file": f"assets/bg/{out_name}.webp",
            "width": w,
            "height": h,
            "bytes": out_path.stat().st_size,
            "top_luminance_L": round(top_l, 4),
            "center_luminance_L": round(center_l, 4),
            "card_contrast_ratio": round(cr_card, 2),
            "hud_white_contrast_ratio": round(cr_hud, 2),
        })

    # Generate ~2KB pre-baked Gaussian blurred dark green Victory Settlement background (375x812 WebP)
    green_img = Image.open(OUT_DIR / "bg" / "bg_classic_green.webp").convert("RGB")
    v_img = green_img.resize((375, 812), Image.Resampling.LANCZOS)
    v_img = v_img.filter(ImageFilter.GaussianBlur(radius=32))
    v_img = ImageEnhance.Brightness(v_img).enhance(0.68)
    v_path = OUT_DIR / "bg" / "victory_blur.webp"
    # Tune quality to stay right around ~2KB (1.5KB - 2.6KB)
    best_q = 40
    for q in (60, 50, 40, 32, 24, 18):
        v_img.save(v_path, "WEBP", quality=q, method=6)
        sz = v_path.stat().st_size
        best_q = q
        if sz <= 2500:
            break
    manifest["victory_blur"] = {
        "file": "assets/bg/victory_blur.webp",
        "width": 375,
        "height": 812,
        "bytes": v_path.stat().st_size,
        "quality": best_q,
    }

def process_card_backs(manifest):
    backs = [
        ("back_crimson_classic", "back_crimson_classic"),
        ("back_cute_corgi", "back_cute_corgi"),
        ("back_botanical_fern", "back_botanical_fern"),
        ("back_starry_royal", "back_starry_royal_v2"),
    ]
    for out_name, raw_prefix in backs:
        raw_path = latest_raw(raw_prefix)
        img = Image.open(raw_path).convert("RGB")
        # Crop strictly 2:3 -> 240x360
        img = crop_to_aspect(img, 240, 360)
        # Add clean uniform 6px #F3F3F3 crisp card frame and 15px rounded corners (6.25% of width)
        rgba = img.convert("RGBA")
        # Slight inner clean frame overlay to guarantee uniform razor-clean border
        border = Image.new("RGBA", (240, 360), (0, 0, 0, 0))
        bd = ImageDraw.Draw(border)
        bd.rounded_rectangle([1, 1, 238, 358], radius=14, outline=(243, 243, 243, 255), width=6)
        bd.rounded_rectangle([0, 0, 239, 359], radius=15, outline=(185, 185, 185, 220), width=1)
        rgba = Image.alpha_composite(rgba, border)
        rgba = round_corners_rgba(rgba, 15)

        out_path = OUT_DIR / "backs" / f"{out_name}.webp"
        rgba.save(out_path, "WEBP", quality=88, method=6)
        manifest["card_backs"].append({
            "file": f"assets/backs/{out_name}.webp",
            "width": 240,
            "height": 360,
            "aspect": "2:3",
            "bytes": out_path.stat().st_size,
        })

def process_court_and_joker(manifest):
    courts = [
        "court_red_j", "court_red_q", "court_red_k",
        "court_black_j", "court_black_q", "court_black_k",
    ]
    for name in courts:
        raw_path = latest_raw(name)
        img = Image.open(raw_path).convert("RGB")
        # Cut out light gray paper background to smooth transparent RGBA so it blends on both Classic & Big-Font paper
        cutout = remove_paper_bg_court(img)
        out_path = OUT_DIR / "court" / f"{name}.webp"
        cutout.save(out_path, "WEBP", quality=88, method=6)
        manifest["court_cards"].append({
            "file": f"assets/court/{name}.webp",
            "width": cutout.width,
            "height": cutout.height,
            "bytes": out_path.stat().st_size,
        })

    # Purple-Gold Neon Joker (strict 2:3 -> 240x360)
    joker_raw = latest_raw("joker_wild_fullbleed")
    j_img = Image.open(joker_raw).convert("RGB")
    j_img = crop_to_aspect(j_img, 240, 360).convert("RGBA")
    # Crisp purple-gold neon rim
    rim = Image.new("RGBA", (240, 360), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    rd.rounded_rectangle([1, 1, 238, 358], radius=14, outline=(255, 213, 79, 240), width=3)
    rd.rounded_rectangle([4, 4, 235, 355], radius=12, outline=(186, 104, 200, 200), width=2)
    j_img = Image.alpha_composite(j_img, rim)
    j_img = round_corners_rgba(j_img, 15)
    j_path = OUT_DIR / "joker" / "joker_wild.webp"
    j_img.save(j_path, "WEBP", quality=90, method=6)
    manifest["joker"] = {
        "file": "assets/joker/joker_wild.webp",
        "width": 240,
        "height": 360,
        "aspect": "2:3",
        "bytes": j_path.stat().st_size,
    }

def process_trophies(manifest):
    trophies = [
        ("trophy_tier1_starter", "trophy_tier1_starter"),
        ("trophy_tier2_bronze", "trophy_tier2_bronze"),
        ("trophy_tier3_silver", "trophy_tier3_silver"),
        ("trophy_tier4_gold", "trophy_tier4_gold"),
    ]
    for out_name, raw_prefix in trophies:
        raw_path = latest_raw(raw_prefix)
        img = Image.open(raw_path).convert("RGB")
        cutout = remove_white_bg(img, threshold=236, feather=26)
        cutout = cutout.resize((256, 256), Image.Resampling.LANCZOS)
        out_path = OUT_DIR / "trophies" / f"{out_name}.png"
        cutout.save(out_path, "PNG", optimize=True)
        manifest["trophies"].append({
            "file": f"assets/trophies/{out_name}.png",
            "width": 256,
            "height": 256,
            "bytes": out_path.stat().st_size,
        })

def process_gift_boxes(manifest):
    lid_raw = Image.open(latest_raw("gift_box_lid")).convert("RGB")
    base_raw = Image.open(latest_raw("gift_box_base")).convert("RGB")
    lid_cut = remove_white_bg(lid_raw, threshold=236, feather=24).resize((249, 263), Image.Resampling.LANCZOS)
    base_cut = remove_white_bg(base_raw, threshold=236, feather=24).resize((296, 296), Image.Resampling.LANCZOS)

    # 7 jewel color tiers (preserve gold ribbon, except Amber tier gets ruby-gold contrast ribbon)
    tiers = [
        (1, "Emerald", 155, 1.00, 1.00, None),
        (2, "Sapphire", 220, 1.08, 0.98, None),
        (3, "Amber", 34, 1.12, 1.04, 352),
        (4, "Ruby", 352, 1.15, 0.96, None),
        (5, "Amethyst", 274, 1.08, 0.96, None),
        (6, "Rose", 328, 1.08, 1.02, None),
        (7, "DiamondCyan", 190, 1.05, 1.06, None),
    ]
    for tier, label, hue, sm, vm, rshift in tiers:
        lid_col = recolor_gift_box(lid_cut, hue, sm, vm, rshift)
        base_col = recolor_gift_box(base_cut, hue, sm, vm, rshift)
        lid_path = OUT_DIR / "gifts" / f"gift_{tier}_lid.png"
        base_path = OUT_DIR / "gifts" / f"gift_{tier}_base.png"
        lid_col.save(lid_path, "PNG", optimize=True)
        base_col.save(base_path, "PNG", optimize=True)
        manifest["gifts"].append({
            "tier": tier,
            "color": label,
            "lid_file": f"assets/gifts/gift_{tier}_lid.png",
            "lid_bytes": lid_path.stat().st_size,
            "base_file": f"assets/gifts/gift_{tier}_base.png",
            "base_bytes": base_path.stat().st_size,
        })

def process_puzzles(manifest):
    puzzles = [
        (1, "puzzle_act1", "puzzle_act1_cottage", 3),
        (2, "puzzle_act2", "puzzle_act2_harbor", 6),
        (3, "puzzle_act3", "puzzle_act3_aurora", 8),
    ]
    for act, out_name, raw_prefix, grid in puzzles:
        raw_path = latest_raw(raw_prefix)
        img = Image.open(raw_path).convert("RGB")
        hd = crop_to_aspect(img, 768, 768)
        hd_path = OUT_DIR / "puzzles" / f"{out_name}.webp"
        hd.save(hd_path, "WEBP", quality=84, method=6)

        # Authentic 13x13 low-res suspense mosaic per Spec Section 4.4
        mosaic = hd.resize((13, 13), Image.Resampling.BILINEAR)
        mosaic_path = OUT_DIR / "puzzles" / f"{out_name}_mosaic.webp"
        mosaic.save(mosaic_path, "WEBP", lossless=True)

        manifest["puzzles"].append({
            "act": act,
            "grid": f"{grid}x{grid}",
            "hd_file": f"assets/puzzles/{out_name}.webp",
            "hd_size": "768x768",
            "hd_bytes": hd_path.stat().st_size,
            "mosaic_file": f"assets/puzzles/{out_name}_mosaic.webp",
            "mosaic_size": "13x13",
            "mosaic_bytes": mosaic_path.stat().st_size,
        })

def main():
    manifest = {
        "backgrounds": [],
        "victory_blur": {},
        "card_backs": [],
        "court_cards": [],
        "joker": {},
        "trophies": [],
        "gifts": [],
        "puzzles": [],
    }
    process_backgrounds(manifest)
    process_card_backs(manifest)
    process_court_and_joker(manifest)
    process_trophies(manifest)
    process_gift_boxes(manifest)
    process_puzzles(manifest)

    manifest_path = OUT_DIR / "asset_manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print(json.dumps(manifest, indent=2, ensure_ascii=False))

if __name__ == "__main__":
    main()
