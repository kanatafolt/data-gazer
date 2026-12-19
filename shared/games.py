"""Game identifiers and display names shared by independent features."""
import json
from pathlib import Path

GAMES = json.loads(Path(__file__).with_name("games.json").read_text(encoding="utf-8"))
