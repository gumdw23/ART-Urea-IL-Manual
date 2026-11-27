import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "manual-site" / "manual-data.json"

PUBLIC_KEYS = [
    "schemaVersion", "project", "tails", "intermediates",
    "singleCore", "doubleCore", "controlCore",
]


def resolve_source() -> Path:
    env_path = os.environ.get("UREA_VAULT_DATA")
    candidates = []
    if env_path:
        candidates.append(Path(env_path))

    documents_root = ROOT.parent
    candidates.append(
        documents_root / "ART" / "Workspaces" / "ART-Urea-IL-Visual-Library" /
        ".obsidian" / "plugins" / "urea-il-visual-library" / "data.json"
    )
    candidates.append(
        documents_root.parent / "Desktop" / "G drive" / "ART" /
        "ART-Urea-IL-Visual-Library" / ".obsidian" / "plugins" /
        "urea-il-visual-library" / "data.json"
    )
    for candidate in candidates:
        if candidate.exists():
            return candidate

    workspace_root = documents_root / "ART" / "Workspaces"
    if workspace_root.exists():
        matches = list(workspace_root.glob(
            "*/.obsidian/plugins/urea-il-visual-library/data.json"
        ))
        if len(matches) == 1:
            return matches[0]

    raise SystemExit(
        "UREA source data not found. Checked UREA_VAULT_DATA and ART workspace paths."
    )


SOURCE = resolve_source()
with SOURCE.open("r", encoding="utf-8") as f:
    data = json.load(f)

public_data = {key: data[key] for key in PUBLIC_KEYS if key in data}
# Only fields already displayed in the Building Blocks table are public.
BUILDING_PUBLIC_FIELDS = ('bucket', 'chemical', 'role', 'formula', 'mw', 'supplier', 'tier', 'smiles', 'svg')
public_data["buildingBlocks"] = [{k: b[k] for k in BUILDING_PUBLIC_FIELDS if k in b} for b in data.get("buildingBlocks", [])]
TARGET.parent.mkdir(parents=True, exist_ok=True)
with TARGET.open("w", encoding="utf-8") as f:
    json.dump(public_data, f, ensure_ascii=False, separators=(",", ":"))

single = len(public_data.get("singleCore", {}).get("cards", []))
double = len(public_data.get("doubleCore", {}).get("cards", []))
control = len(public_data.get("controlCore", {}).get("cards", []))
print(f"Source: {SOURCE}")
print(f"Synced UREA Manual data: single={single}, double={double}, control={control}")
print(f"Output: {TARGET}")
