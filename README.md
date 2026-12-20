# Spire Coach — Slay the Spire 2 Coaching Overlay

**Spire Coach** is a cross-platform, zero-mod-required coaching overlay and second-monitor companion for **Slay the Spire 2**, powered by live empirical game data from [Spire Codex](https://spire-codex.com).

## Features

### 5 Coaching Modules
1. **Draft & Deck Coach**: 3-card reward comparator searchable across all 595 STS2 cards, dynamic **PICK vs. SKIP** verdict with Skip Threshold scaled by Act & deck size, 6 deck health pillars (Frontload, Block, Scaling, Draw, Energy Curve, Deck Lean), archetype detection, Campfire Smith upgrade priorities, Shop removal priorities, and live editable deck chips.
2. **Combat Math & Exact Hypergeometric Draw Odds**: Multi-enemy incoming damage calculator (Strength, Weak `0.75×`, Vulnerable `1.5×`, Frail `0.75×`, per-hit flooring, multi-hits, Lethal alert, exact Block needed for 0 HP loss) paired with an exact hypergeometric draw probability engine (including Discard Pile reshuffle math) for Block, Attacks, Powers, and any Pinned Card in the next 1–10 draws.
3. **Bestiary & Threats**: Act-filtered Boss & Elite move state machines (`Overgrowth`, `Underdocks`, `Hive`, `Glory`), Ascension HP & damage toggles, Innate Powers (e.g., Artifact), character-specific Codex Fatal Rates & Avg Damage, and tailored deck counter-tips.
4. **Campfire, Shop & Ancients Coach**: Rest vs. Smith advisor (HP%, Ascension, campfire relics, #1 Smith target), Shop gold efficiency guide, and an 8-Ancient blessing comparator (`Neow`, `Darv`, `Tezcatara`, `Pael`, `Nonupeipe`, `Orobas`, `Tanx`, `Vakuu`).
5. **Run History & Habits**: Drag-and-drop `history/*.run` & `current_run.save` analyzer tracking win rate, Win vs. Loss deck size, card-skip discipline, per-character stats, deadliest nemesis encounters, and personalized habit-fix diagnostics.

### Integration Modes
- **Frameless Always-On-Top Electron Overlay** (Windows, macOS, Linux / Steam Deck):
  - Starts in a slim, non-blocking **Compact HUD** docked to the top-right edge (with **Mini Pill**, **Dock Left/Right**, and **Full Panel** toggles so it never covers your hand or reward cards)
  - `Ctrl/Cmd+Shift+O`: Show / Hide overlay
  - `Ctrl/Cmd+Shift+L`: Toggle click-through lock (`setIgnoreMouseEvents(true, { forward: true })`)
  - `Ctrl/Cmd+Shift+S`: **Instant Screen Scan** — defaults to **Windows Native WinRT OCR (~0.3s, 0 VRAM, zero game lag)** feeding matched card names directly into Spire Codex's PICK/SKIP scorer, with optional Local Vision LLM mode
  - Live opacity slider and close (`×`) button
- **Deterministic Beam-Search Combat Turn Solver** (`src/engine/combatSolver.ts`):
  - Inspired by top STS2/STS solvers (`CombatSolver`, `spire-mentor`), runs a <5ms CPU beam search over your hand, energy, and enemies to find exact Lethal lines, 0-HP-loss lines, and optimal buff/Vulnerable play ordering.
- **Custom Slay the Spire 2 Ollama Model (`spire-coach-sts2`) + Spire Codex RAG**:
  - Run `npm run build:ollama` (or click **Build spire-coach-sts2** in the **AI & Screen Engine** tab) to compile [ollama/Modelfile.spire-coach](ollama/Modelfile.spire-coach) from live Spire Codex data (`qwen2.5:1.5b` or `qwen2.5:0.5b`, tuned with `num_thread 4` to keep STS2 smooth on laptops).
  - Before every decision call, [src/engine/sts2RagContext.ts](src/engine/sts2RagContext.ts) injects verified Spire Codex card text, win-rates, 6 deck pillars, Active Act Boss state machines, and Beam-Search lines so `spire-coach-sts2` delivers grounded `verdict` / `reasons` / `watch_out` calls with zero hallucinated stats.
- **Multi-Runtime Local AI Support** (`server/ollamaClient.mjs`, `server/ocrEngine.mjs`):
  - Works with **Windows Native OCR** (default for screen reading), **`llama.cpp` `llama-server`** (`:8080`, fastest CPU/GPU GGUF inference), **LM Studio** (`:1234`), **Ollama** (`:11434`, auto-startable), or any custom OpenAI-compatible local endpoint.
- **Zero-Mod Read-Only Save Watcher** (`server/saveWatcher.mjs`):
  - Auto-discovers and watches `current_run.save`, `current_run_mp.save`, `history/*.run`, and optional `spire_coach_live.json` across Windows (`%APPDATA%\SlayTheSpire2\steam\*\profile*\saves`), macOS (`~/Library/Application Support/SlayTheSpire2/...`), and Linux / Steam Deck (native `~/.local/share/SlayTheSpire2` + Proton `compatdata/2868840`).
  - Supports real STS2 save schema v14–v22 (`CARD.*`, `RELIC.*`, `POTION.*`, `CHARACTER.*`, `ENCOUNTER.*`, enchantments, `map_point_history`, `visited_map_coords`, and nested `acts[].rooms`).
- **Second-Monitor Web Companion + Single-File Standalone HTML**:
  - Run `npm run bridge` to serve the read-only HTTP + SSE bridge on `http://127.0.0.1:43821`, then open the web UI with `?bridge=1`.
  - Run `npm run build:standalone` to bundle `dist/` into a single offline HTML file (`dist/spire-coach-standalone.html`).
- **Optional Read-Only C# Companion Mod** (`companion-mod/`):
  - Godot 4.5 / `.NET 9` (`affects_gameplay: false`) live mid-combat telemetry exporter (`spire_coach_live.json`). See [`companion-mod/README.md`](companion-mod/README.md).

## Quick Start

```bash
npm install
npm run dev              # Launch web companion (http://localhost:5173)
npm run bridge           # Optional read-only local save bridge (:43821, use ?bridge=1)
npm run overlay:dev      # Launch frameless transparent Electron overlay
```

## Scripts

```bash
npm test                 # Run Vitest unit test suite
npm run build            # Type-check & production Vite build
npm run build:standalone # Build single-file offline dist/spire-coach-standalone.html
npm run sync:codex       # Refresh src/data/codex-snapshot.json from spire-codex.com
```
