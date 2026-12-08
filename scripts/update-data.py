"""Regenerate local game data and asset cache from reviewed source revisions."""
import concurrent.futures
import json
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public/assets"
CONSTANTS = "odota/dotaconstants/3c962c20ddec8b9eb5f488c3da98aa92f408110f/build/"
GAME = "dotabuff/d2vpkr/4d9a9e23477de4d692b35de737187592aeafa0bb/dota/"
TRACKING = "SteamTracking/GameTracking-Dota2/6e36e6ffc55c2878dacdf08a32f930518ff06518/game/dota/pak01_dir/"
ART = "lexogrine/dota2-assets/28300e78694d4254701fa3f531e3e2ee5edbc03a/"
PORTRAITS = "AbstractStatus/dota_hero_img/7765c6546fbd490153345692724d77e96fb0b70b/"
RAW = "https://raw.githubusercontent.com/"


def fetch(path):
    with urlopen(RAW + path, timeout=30) as response:
        return response.read()


def read(path):
    return fetch(path).decode("utf-8-sig")


def snapshot_image(folder, key, official_path):
    target = ASSETS / folder / f"{key}.webp"
    if not target.is_file():
        try:
            contents = fetch(ART + folder + "/" + target.name)
        except OSError as error:
            print(f"{folder}/{key}: {error}; using the official CDN as fallback")
            return "https://cdn.fastly.steamstatic.com" + official_path.split("?")[0]
        if contents[:4] != b"RIFF" or contents[8:12] != b"WEBP":
            raise ValueError(f"Invalid WebP file for {folder}/{key}")
        target.write_bytes(contents)
    return f"assets/{folder}/{target.name}"


def cache_portrait(hero, gallery, converter):
    source = gallery.get(hero["key"])
    if not source:
        return
    target = ASSETS / "portraits" / f'{hero["key"]}.webp'
    if not target.is_file() and converter:
        try:
            contents = fetch(PORTRAITS + quote(source))
        except OSError as error:
            print(f"portrait/{hero['key']}: {error}; using regular hero artwork")
            return
        if not contents.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"Invalid portrait: {source}")
        converted = subprocess.run(
            [converter, "png:-", "-strip", "-quality", "88", "webp:-"], input=contents,
            capture_output=True, check=True
        )
        target.write_bytes(converted.stdout)
    if target.is_file():
        hero["portrait"] = f"assets/portraits/{target.name}"


def main():
    gallery = json.loads((ROOT / "scripts/hero-portraits.json").read_text())
    converter = shutil.which("magick")
    categories = json.loads((ROOT / "src/data/categories.json").read_text())
    source_heroes = json.loads(read(CONSTANTS + "heroes.json"))
    source_items = json.loads(read(CONSTANTS + "items.json"))
    patch = json.loads(read(CONSTANTS + "patch.json"))[-1]
    hero_list = set(re.findall(r'"(npc_dota_hero_[^"]+)" ""', read(TRACKING + "scripts/heroes.herolist")))
    hero_list.discard("npc_dota_hero_target_dummy")
    if hero_list != {hero["name"] for hero in source_heroes.values()}:
        raise ValueError("The game hero list and OpenDota roster differ")

    raw_items = read(GAME + "scripts/npc/items.txt")
    definitions = dict(re.findall(r'^\t"(item_[^"]+)"\s*\{(.*?)(?=^\t\})', raw_items, re.M | re.S))
    shops = read(GAME + "scripts/shops.txt")
    consumable_groups = re.findall(r'"(?:consumables|pregame_consumables)"\s*\{([^{}]+)\}', shops)
    consumables = set(re.findall(r'"item"\s+"item_([^"]+)', "\n".join(consumable_groups)))
    translations = dict(
        (key.lower(), value.replace(r'\"', '"'))
        for key, value in re.findall(
            r'^\s*"DOTA_Tooltip_ability_item_([^"]+)"\s+"((?:[^"\\]|\\.)*)"',
            read(GAME + "resource/localization/abilities_russian.txt"), re.M | re.I
        )
    )
    heroes = []
    for hero in source_heroes.values():
        key = hero["name"].removeprefix("npc_dota_hero_")
        heroes.append({
            "id": hero["id"], "key": key, "name": hero["localized_name"], "attribute": hero["primary_attr"],
            "image": hero["img"], "aliases": hero.get("aliases", []),
            "large": f"https://cdn.fastly.steamstatic.com/apps/dota2/videos/dota_react/heroes/renders/{key}.webm",
        })
    heroes.sort(key=lambda hero: hero["name"].casefold())

    items = []
    for key, item in source_items.items():
        fields = dict(re.findall(r'^\t\t"(\w+)"\s+"([^"]+)"', definitions.get("item_" + key, ""), re.M))
        groups = [group for group, keys in categories.items() if key in keys]
        if (
            not fields or not item.get("dname") or not item.get("id") or not item.get("cost")
            or item.get("tier") or key in consumables or key.startswith("recipe_")
            or fields.get("ItemPurchasable") == "0" or fields.get("ItemIsNeutralDrop") == "1"
            or fields.get("ItemIsObsolete") == "1" or re.fullmatch(r"dagon_[2-5]", key)
            or (not groups and not 2000 <= item["cost"] <= 6000)
        ):
            continue
        description = translations.get(key + "_description", "")
        if key == "gungir":
            # The Russian game string swaps the duration and radius tokens.
            description = description.replace("%duration%", "%temporary%").replace(
                "%radius_tooltip%", "%duration%"
            ).replace("%temporary%", "%radius_tooltip%")
        description = re.sub(r"<[^>]*>", "", re.sub(r"<br\s*/?>|</h1>", "\n", description, flags=re.I))
        values = {stat["key"]: stat["value"] for stat in item.get("attrib", []) if "value" in stat}
        description = re.sub(r"%([a-z0-9_]+)%", lambda match: str(values.get(match[1], match[0])), description, flags=re.I)
        localized = description.replace("%%", "%").replace(r"\n", "\n")
        if re.search(r"%[a-z0-9_]+%|\{", localized, re.I):
            localized = ""
        items.append({
            "id": item["id"], "key": key, "name": item["dname"], "ru": translations.get(key, item["dname"]),
            "cost": item["cost"], "image": item["img"], "categories": groups, "available": True,
            "description": localized,
            "abilities": [
                {"type": ability["type"], "name": ability.get("title", ""),
                 "description": re.sub(r"<[^>]*>", "", ability.get("description", ""))}
                for ability in item.get("abilities", []) if ability.get("description")
            ],
            "stats": [
                stat["display"].replace("{value}", str(stat["value"])) for stat in item.get("attrib", [])
                if stat.get("display") and "value" in stat and not stat.get("footer")
            ],
        })

    if len({item["id"] for item in items}) != len(items):
        raise ValueError("Duplicate item identifiers")
    counts = Counter(group for item in items for group in item["categories"])
    if counts["boots"] < 1 or counts["damage"] < 3 or counts["farm"] < 2:
        raise ValueError(f"Insufficient item pools: {counts}")
    for folder in ("heroes", "items", "portraits"):
        (ASSETS / folder).mkdir(parents=True, exist_ok=True)
    jobs = [(folder, entry) for folder, entries in (("heroes", heroes), ("items", items)) for entry in entries]
    def cache_art(job):
        folder, entry = job
        entry["image"] = snapshot_image(folder, entry["key"], entry["image"])
        if folder == "heroes":
            cache_portrait(entry, gallery, converter)
    with concurrent.futures.ThreadPoolExecutor(12) as executor:
        list(executor.map(cache_art, jobs))

    data = {"patch": patch["name"], "patchDate": patch["date"], "heroes": heroes, "items": items}
    (ROOT / "src/data/game.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(heroes)} heroes, {len(items)} items, patch series {patch['name']}: {dict(counts)}")


if __name__ == "__main__":
    main()
