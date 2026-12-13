# Spire Coach Telemetry — Optional Read-Only C# Companion Mod

Spire Coach works **zero-mod** out of the box by watching `current_run.save`, `current_run_mp.save`, and `history/*.run`.

If you also want **live mid-combat telemetry** (exact hand, draw/discard/exhaust piles, energy/stars, enemy intents & powers, and offered card rewards updated every ~450ms), you can optionally build and install this read-only companion mod (`affects_gameplay: false`).

## Requirements

- [.NET 9 SDK](https://dotnet.microsoft.com/download/dotnet/9.0)
- Godot 4.5.1 C# SDK (`Godot.NET.Sdk/4.5.1`, restored automatically via NuGet)
- A local installation of **Slay the Spire 2** (for `sts2.dll`, which is never committed to git)

## Build Instructions

1. Locate `sts2.dll` inside your Slay the Spire 2 installation directory (for example `data_sts2_windows_x86_64/sts2.dll` or `Slay the Spire 2/sts2.dll`).
2. Either copy `sts2.dll` into `companion-mod/` (gitignored) or pass `-p:Sts2GameDir="..."` directly to `dotnet build`:

```bash
cd companion-mod
dotnet build -c Release -p:Sts2GameDir="C:\Program Files (x86)\Steam\steamapps\common\Slay the Spire 2\data_sts2_windows_x86_64"
```

## Install Instructions

1. Open your Slay the Spire 2 `mods` folder:
   - **Windows**: `%APPDATA%\SlayTheSpire2\mods\SpireCoachTelemetry\`
   - **macOS**: `~/Library/Application Support/SlayTheSpire2/mods/SpireCoachTelemetry/`
   - **Linux / Steam Deck**: `~/.local/share/SlayTheSpire2/mods/SpireCoachTelemetry/` (or inside Proton `compatdata/2868840`)
2. Copy these two files from `companion-mod/bin/Release/net9.0/`:
   - `SpireCoachTelemetry.dll`
   - `SpireCoachTelemetry.json`
3. Launch Slay the Spire 2 with modding enabled. The mod declares `"affects_gameplay": false` and uses defensive read-only reflection to atomically write `spire_coach_live.json` into your active STS2 `saves/` directory.
4. Spire Coach's `saveWatcher.mjs` automatically detects `spire_coach_live.json` and switches the Combat Math & Draft Coach modules to live telemetry.
