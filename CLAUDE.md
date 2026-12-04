# TurboHero Blocks — project notes

A WebGL 1.0 voxel sandbox game for **kids who love superheroes and electric cars**, set in a **real
neighbourhood: Nor Nork 5th + 7th + 8th + 9th microdistricts, Yerevan**, built from OpenStreetMap data, Minecraft-style.
Public repo: keep it free of personal details (see `CLAUDE.local.md`, which is git-ignored, for private context).
`index.html` (markup) + `css/` + `js/` (small classic scripts) + `js/maps/nornork.js` (generated map data).
There are no runtime dependencies, no build step, no asset files and no network requests. Open `index.html` in
Chrome or Firefox to play (works from `file://`).

## Hard constraints (do not break)
- **No build step, zero external requests.** No CDNs, fonts, images or audio files. Textures are drawn procedurally
  into a 512×16 canvas atlas; all sound is synthesized with Web Audio. Map data is pre-converted by a developer tool
  (`tools/maps/build_map.js`) into a JS file; the game never downloads anything.
- **Only the real world.** The user asked to keep only the real map (the generated Green Hills / Desert / Snow / Moon
  worlds were removed on 2026-11-27). Animals are only dogs (bark, chase cats) and cats (run from dogs).
- **Look: Minecraft-style blocks, light on the GPU.** Buildings are solid block boxes, one block per floor, with a
  window texture; no detailed models.
- **Map data source: OpenStreetMap (ODbL) + SRTM elevation.** Do NOT scrape Google / Yandex maps (their terms forbid
  it). Keep the credit "© OpenStreetMap contributors" visible (world chooser card + map file header).
- **Must keep working from `file://`.** That is why the JS is plain classic `<script src>` files, not ES modules
  (Chrome blocks modules over `file://`). All scripts share one global scope: top-level `const`/`function` in one
  file is visible to files loaded after it. **Load order in `index.html` matters**, and a top-level name may only
  be declared once across all files. Code that needs the GL context or the DOM runs from `init*()` functions
  called by `js/main.js`, not at load time.
- **Target GPU: AMD Radeon HD 6670/7670 (TeraScale 2, old Catalyst/ANGLE drivers).** Use pure WebGL 1.0
  (`getContext('webgl', {antialias:false, alpha:false, powerPreference:'high-performance'})`).
  No WebGL2, `sampler2DArray`, instancing, extensions or mipmaps. Keep shaders GLSL ES 1.00 and lightweight.
  The device pixel ratio is capped at 1.25 (`MAX_PIXEL_RATIO`). The map world draws ~110k quads per frame with the
  shorter view distance (`fogNear 34 / fogFar 92`); don't make it heavier.
- **Kid-proof.** No health or damage. Every failure state has a way out: `R` / 🏠 teleports home, an empty
  battery drops to a slow eco speed instead of stranding the car, and New World asks for confirmation. Toasts
  and prompts are big, friendly and use emoji.
- **All three input styles must keep working:** keyboard + mouse with pointer lock, touch (arrow D-pad +
  drag-to-look + on-screen buttons), and an Android TV remote held in one hand (`js/remote.js`; tested target:
  an Android TV 14 box with the VIA browser = Android WebView, and a RockTek RC45 remote).
- **No personal details in the repo** (it is public): no names, addresses, family or health details in code,
  comments, docs or commit messages. Private context lives in `CLAUDE.local.md` (git-ignored).

## Code map (in load order)
| File | What's there |
|---|---|
| `index.html` | HUD, touch controls and menu markup; the ordered list of `<script>` tags. |
| `css/game.css` / `css/touch.css` / `css/remote.css` | HUD + menu styles / touch layout (scoped under `body.touch`) / remote menu help (`body.remote`). |
| `js/config.js` | Current world size (`let WORLD_X/Z/HEIGHT`, `CHUNKS_X/Z`; set by `setWorldSize`), `BLOCK.*` ids, `BLOCK_NAMES`, `TILE.*` atlas tiles, `BLOCK_TEXTURES` ([top,bottom,side]), `IS_CUTOUT`, `IS_GLOWING`, fog defaults, tuning tables: `PLAYER_SIZE`, `PLAYER_MOVE`, `CAR_TUNING`, `CAR_COLORS` (random paint for summons). |
| `js/util.js` | `$`, `clamp`, `randSpread`, `mulberry32`, `hash2`, `valueNoise`, `forwardOf(yaw)`, `rightOf(yaw)`. |
| `js/events.js` | `events.on(name, fn)` / `events.emit(name, data)`, with the list of every game event. |
| `js/lang/hy.js` | `LANG_HY`: English text → Armenian. |
| `js/i18n.js` | `tr(text, parts)`, `language`, `setLanguage` (emits `language`), `data-t` elements in `index.html`, 🌐 `.langBtn` buttons (start screen + guide), `LANG_KEY` storage. `initI18n` runs first in `main.js`. |
| `js/maps/nornork.js` | **Generated** by `tools/maps/build_map.js` (don't edit): `MAP_NORNORK` = size, RLE+base64 column layers (ground, surface, wall, top, street), `streets` [hy, en], `pois` [icon, hy, en, x, z], `trees`, `start` {x, z, yaw}, parked `cars`. |
| `js/worlds.js` | `WORLD_THEMES` registry (one entry: 🏙️ Nor Nork 5, 7, 8 & 9; sky, fog distance, gravity, clouds, dayNight, credit, map). `worldTheme`, `findWorldTheme`. |
| `js/textures.js` | Paints the atlas tiles (20 of 32; new tiles go at the END so older tiles keep their random pixels), incl. window walls: panel, tuff, plaster, roof. `tileAverageColors`, `blockParticleColor`. |
| `js/world.js` | `world` Uint8Array, `blockIndex(x,y,z)=(y*WORLD_Z+z)*WORLD_X+x`, `setWorldSize` (reallocates; old chunk buffers via `chunksRetired`), `getBlock`, `isSolid` (out of bounds = solid), `setBlock` (records `edits`, marks chunks dirty), `setBlockRaw`, `chunks`, `surfaceY`, `raycast`. |
| `js/laps.js` | Ring-road laps, timed per ring of `map.rings` (`ringAt`): progress = angle turned around its centre while on its streets (shortcuts don't count; changing ring starts over), `lap` event `{ring, time, record}`, `progress.bestLap` (main ring `n89`) / `bestLaps` (others), `lapText` (car panel). `keepCarInside`: a car that somehow gets over the hedge is put back on the road. |
| `js/mapworld.js` | `generateWorld(seed)` → `generateMapWorld` (decode layers; stone/dirt/surface columns, buildings as wall blocks up to `top`, `growTree`), `homePoint()` (start + R/🏠), `updatePlace` (street + nearest place, emits `streetVisited` / `placeVisited`), `placeText` (HUD 📍 line, in the current language: `localName`), `isMapGrass`, `isPlayArea` (inside the ring: not the hedge / scenery). |
| `js/math3d.js` | `perspective`, `viewFrom(eye, forward)`, `multiply` (column-major). |
| `js/shaders.js` | GLSL: world (textured, alpha-test, baked shade, fog, `uLight`) and colour (vertex colour + `uXf` + `uAlpha` + `uLight`). |
| `js/mesher.js` | `CUBE_FACES`, `buildChunkMesh`: hidden-face culling, face shade × per-corner AO, AO-based quad flip, road-stripe rotation. |
| `js/batch.js` | `Batch`, `opaqueBatch`/`glowBatch`, `setTransform(x,y,z,yaw,pitch)`, `resetTransform`, `pushBox`. |
| `js/renderer.js` | `initRenderer`, `rebuildChunk` (buffers created lazily), `render` (sky/light from daynight, chunks culled by the world's fog distance → opaque batch → outline → additive glow). |
| `js/audio.js` | `initAudio` (on the PLAY gesture), motor hum, `setMuted`, `playTone`/`playNoise`, `SFX.*`. |
| `js/state.js` | `player`, `cars`, `orbs`, `particles`, `beams`, `clouds`, `litTNT`, `game` (time, paused, started, touchMode, remoteMode, dayTime, …), `cooldowns`, `camera`, `keys`, `dpad`, `remote`, `isForwardHeld()`…, `byInput(keyboard, touch, remote)`, `makeCar`, `spawnStarterCars` (map's parked cars), `spawnOrbs` (15 random), `spawnClouds`, `spawnParticle`. |
| `js/physics.js` | `boxHitsBlocks`, `moveEntity` (substeps, auto-step 1 block), `carHitsBlocks`, `moveCar`, `blockOverlapsCar`. |
| `js/gameplay.js` | `setHeroMode`, `enterCar`/`exitCar`, `summonEV`, `goHome` (→ `homePoint`), TNT, `heroBlast`, `breakBlock`/`placeBlock`, `interact` (E), `jumpPressed`, `toggleMute`. |
| `js/update.js` | `updatePlayer`, `updateCar` (+ pads, per-type speed), TNT/particles/orbs, `updateCamera`, `update(dt)` (emits `update`, autosave every 5 s). |
| `js/cars.js` | `CAR_TYPES` registry: 0 truck, 1 sports EV, 2 roadster (starters), 3 Police Patrol EV, 4 Mega Monster Truck, 5 Rocket Racer, 6 Golden Hero Supercar, 7 Pet Rescue Van, 8 Yerevan Taxi, 9 Fire Rescue Truck. `CAR_WHEELS`, `CAR_PALETTE`, `solid`/`light`/`flasher`, `validCarType`. |
| `js/creatures.js` | `CREATURE_TYPES`: 0 🐶 Dog (barks at people, `chases` cats a bit slower than they run), 1 🐱 Cat (`fears` dogs, flees). `spawnCreatures` (42 on open grass), `wildSteering`, `bumpByCars` (bounce, never harmed). Own seeded `creatureRandom`, never `Math.random`. |
| `js/models.js` | `drawParts`, `drawCar` (+ headlight beams at night), `drawCreature`, `drawSky` (stars at night, sun, moon), `drawOrb`, `drawBeam`, `buildEntityBatches`. |
| `js/hud.js` | `showToast`, `initHUD`, `selectSlot`, `updateHUD` (mission box, 📍 place line, prompts; cached DOM writes). |
| `js/save.js` | One save per world (`worldSaveKey(id)` = `SAVE_KEY-world-<id>`), `CURRENT_WORLD_KEY`, `loadCurrentWorld`, `switchWorld`, `saveGame`/`loadSave` (format at the top), `migrateSave` (moves builds/player/cars when the map has grown; keeps a `-before-…` copy), `startWorld(save)`, `newWorld`. |
| `js/progress.js` | Player progress (`PROGRESS_KEY`, v2; survives New World): `mission`, `count`, unlocked `cars`, `pet`, `timeMode`, `bestLap`, `bestLaps`; v1 data is migrated (missions restart, cars kept, pets other than the cat become a dog). |
| `js/missions.js` | `MISSIONS` (event or check, goal, `when`, reward car), `completeMission`, `missionText`, `progressSummary`. |
| `js/pets.js` | `nearbyInteraction`, `befriend` (adopt / pat), `petSteering`, pet rides on the car roof, kept in `progress.pet`. |
| `js/daynight.js` | 10-minute day (`DAY_LENGTH` 600 s), `nightAmount`, `skyColor`, `dayLight`, `skyBodies`, announcements, Auto / Always day / Always night (`#timeBtn`). Time of day saved per world (`t`). |
| `js/input.js` | `pressKey`/`releaseKey`, `keyCodeOf`, `requestPointerLock`, `initInput`. |
| `js/touch.js` | `setTouchMode`, `updateTouchUI`, D-pad, drag-to-look, buttons, `releaseAllTouch`. |
| `js/remote.js` | TV remote mode: `handleRemoteKeyDown/Up`, `okPressed` (`carAhead`, animals, jump), hold-to-repeat build, `updateRemote` (turn, look, auto-level), Back → pause (`armBackButton`). |
| `js/menu.js` | Every load: mode chooser (TV / PC / Touch) → controls guide → PLAY. Guide = pause screen (G/Esc, Back, ❓/⏸) with progress line, KEEP PLAYING, 🗺️ World (hidden while there is one world), 🌗 Day & night, New World, Change controls. `handleMenuKey` makes every menu remote-friendly. |
| `js/main.js` | Boot: `initRenderer`, `init*` (input, touch, menu, remote, mapworld, missions, creatures, pets, daynight), `loadCurrentWorld`, `startWorld(loadSave())`, `showModeChooser()`, rAF loop. |
| `tools/maps/build_map.js` | Developer tool (plain Node, no packages; `buildMap` is pure: no files or network): OSM + SRTM → `js/maps/<id>.js`. Raw data kept in `tools/maps/<id>/osm.json`, `elevation.json`; `--download` refreshes them (be gentle with the public servers). |

## The map (Nor Nork 5, 7, 8 & 9)
- **7th block**: a second ring (`n7`, ~450 blocks: Hunan Avetisyan + Davit Bek's inner carriageway) joined to the main
  ring (`n89`) by a hedged connector (Vilnius St, way 663238571). Its terrain comes from the same tool config.
- **5th block**: a third ring (`n5`) along Davit Bek, Badal Muradyan, Tevosyan, Galshoyan and Artem Mikoyan. A Davit
  Bek connector joins it to the 7th block and Professor Mkrtchyan joins it to the main ring. The open grass between
  the connector and loop is playable parkland; keep it open, not scenery behind a hedge.
- **Never change `bbox` in `MAPS`**: it fixes the block grid. Saves store raw block indices; `map.origin` says where
  column (0, 0) lies on the grid and `migrateSave` shifts old saves. Grow the map with `extraNorth` (other directions
  would need similar options); the old area must stay in the same place, at the same heights.
- No tree stands on a road or within reach of a ring / connector road (OSM has trees on medians).
- **The main ring is the inside of the real ring road**: Vilnius St + Minsk St go all the way around both districts
  (7 OSM ways listed in `MAPS.nornork.rings`, ~900 blocks ≈ 3.6 km). You can drive round and round.
  - The ring road is widened to 6 blocks; its height profile is smoothed (moving average + max 0.25 block per block)
    and the ground within 8 blocks is eased toward it, so there are no steps at speed.
  - A **hedge** (leaves, 2 blocks thick, 3 high) runs just outside the road; outside it is scenery: real buildings and
    trees within 26 blocks (`scenery`), then grass. Side streets leading out end at the hedge. No animals or orbs
    outside (`isPlayArea`); a car that gets out anyway is put back (`keepCarInside`).
  - Nothing is built on the ring road (buildings that would poke into the wider road are cut), and there are no boost
    pads within 20 blocks of a sharp corner (> 40°). Sharpest corners: 87°, 73°, 67° (north-east part).
  - Autopilot lap times: ~55–70 s at normal speed, ~37–46 s with turbo (the fast-lap mission asks for < 65 s).
- Area: bbox 40.1690–40.1778 N, 44.5582–44.5770 E (OSM relations 18448971 = 9th, 18448970 = 8th, 18448969 = 7th)
  + 96 blocks north → **400×336 blocks, 48 high** after cropping. Scale: 1 block = 4 m on the ground, 1 block per floor, 1 block = 5 m of
  elevation (y = 4 at 1240 m).
- Buildings: floors from `building:levels` (else a guess from type/size); walls: panel (≥ 5 floors or apartments),
  tuff (schools, houses, small buildings), yellow plaster (kindergartens), steel (garages, shops, industrial). Each
  building stands on the lowest ground under it.
- Streets: asphalt widths by class (primary 5 … service 2 blocks), footpaths/steps as stone sidewalks; parking lots get
  a 3×4 ⚡ charger pad; big streets get a 🚀 boost pad every 70 blocks (none near the start / parked cars / sharp
  corners); ~1650 trees (OSM trees + courtyards).
- Start: `MAPS.nornork.start` in the tool: an OSM node (now **HayPost 0059, node 2273546159, by Vilnius St 95**;
  OSM has a second "HayPost 0059" node by Vilnius St 6, which is NOT the one) or a building address. With
  `onStreet` the player stands on that street (Vilnius) right in front of it, facing it; otherwise on open ground
  next to it. The three starter cars park 8–22 blocks along the street. The HayPost is across the road, behind the
  hedge (scenery). The HUD shows the street and the nearest school / kindergarten / shop / playground / bus stop in
  Armenian and English.
- To change the area, the ring or the start: edit `MAPS` in `tools/maps/build_map.js`, run it with `--download` (new
  area) or without (same data), check with `--preview out.png`. `map.origin` is the crop offset.

## Gameplay reference
- Blocks 1–9 (hotbar): Grass, Asphalt Road, Stone, Steel Cyber Panel, Red Hero Brick, Glass, EV Supercharger,
  Turbo Boost Pad, TNT. Terrain/map only: 10 Dirt, 11 Wood, 12 Leaves, 13 Sand, 14 Apartment Wall, 15 Tuff Stone
  Wall, 16 Kindergarten Wall. `NUM_BLOCKS=17`.
- Keys: WASD/arrows move/drive, Space jump (double-tap in Hero Mode = fly; driving = hop + horn), C/Ctrl down,
  Shift run/turbo, E drive / exit / pet an animal / light TNT, F hero blast, V summon EV (max 12), H hero, R home,
  M mute, G guide, 1–9/wheel select block.
- Physics: gravity 28. Walk 5, sprint 7.5, hero 11/16, fly 18/30. Car max 17, turbo 30, boost pad 34, eco 5
  (HUD shows speed×6 as km/h). Battery drains 1.1 %/s (turbo 5 %/s), regenerates 0.6 %/s, chargers add 35 %/s.
- Yaw convention: forward = `(-sin yaw, -cos yaw)`; yaw 0 looks toward −z (north on the map).

## Missions (current list)
1 get into a car · 2 boost pad · 3 charge at a ⚡ charger → 🚓 Police Patrol EV · 4 drive along Vilnius Street ·
5 Hero Mode · 6 fly higher than the rooftops (y > 40) · 7 three orbs → 🚙 Mega Monster Truck · 8 go to a school ·
9 find a playground · 10 drive to a supermarket → 🚀 Rocket Racer · 11 place 15 blocks · 12 make a dog or cat your
pet · 13 pat your pet 3× · 14 take your pet for a drive → 🚑 Pet Rescue Van · 15 drive to Minsk Street → 🏆 Golden
Hero Supercar · 16 drive all the way around Nor Nork (main ring only) · 17 a lap under 65 s → 🚕 Yerevan Taxi ·
18 drive all the way around the 7th block → 🚒 Fire Rescue Truck. Afterwards the HUD
shows "beat your best lap". Special cars are a bit faster (`speed` 1.05–1.2, monster truck 0.95), always in their signature colour.

## How to grow the game
- **New text:** every text the player sees goes through `tr('English {x}', { x })` or `byInput(…)` (which calls `tr`), or is
  in a `data-t` element; look the terms up in the Armenian Wikipedia first (hy.wikipedia.org: language links
  and how often a word is used), then add the Armenian to `js/lang/hy.js` (the key is the exact English text / innerHTML). Names are
  placed so that they need no Armenian case ending. Never compare translated text in code. Armenian is longer: check
  960×540 and 844×390 (`html[lang="hy"]` rules in the CSS).
- **New car:** an entry in `CAR_TYPES` (`js/cars.js`); make it a reward with `reward: { car: <index> }` on a mission.
- **New mission:** an entry in `MISSIONS` (`js/missions.js`): an `event` from `js/events.js` (+ `goal`, `when`) or a
  `check()`. Real places: `placeVisited` (`p.icon`, `p.en`) and `streetVisited` (`s.en`, `s.driving`). Appending at
  the end is safe for existing players.
- **New animal:** an entry in `CREATURE_TYPES` (`js/creatures.js`), optionally `chases` / `fears` / `barks`.
- **New real place:** add it to `MAPS` in the tool, generate `js/maps/<id>.js`, add a `<script>` before
  `js/worlds.js` and an entry in `WORLD_THEMES` (the 🗺️ World button then appears by itself).
- **New thing to react to:** `events.emit('name', data)` in the core code, list it in `js/events.js`, subscribe from
  the feature's own file. Per-step logic subscribes to `update` via an `init*()` in `main.js`.
- **Persistent rewards** go in `progress` (`js/progress.js`), never in the world save.
- **Lighting:** shaders multiply by `uLight` (`dayLight()`); glowing blocks (shade > 1.01) and the glow batch aren't
  dimmed. Anything that should shine at night goes in the glow batch.
- **Never use `Math.random()` in event listeners** that run during gameplay: tests replay seeded runs.

## TV remote (Android TV)
What reaches a web page (checked in the Android 14 `PhoneWindowManager` and Chromium WebView
`ContentUiEventHandler.shouldPropagateKeyEvent` / `keyboard_code_conversion_android.cc`):
arrows → `ArrowUp`…, OK → `Enter`, colour keys → `e.key` `ColorF0Red` / `ColorF1Green` / `ColorF2Yellow` /
`ColorF3Blue` (keyCode 0, match on `e.key`), Page ▲▼ → `PageUp`/`PageDown`, Channel ▲▼ → `ChannelUp`/`ChannelDown`,
digits → `"0"`–`"9"` (`keyCodeOf` makes `Digit1` if `e.code` is empty), `Info`, `ClosedCaptionToggle`. **Never reach
the page:** Back (→ browser back, caught via `popstate`), volume, mute, Home, mic, power. Chrome ignores `pushState`
entries made without a user gesture, so the Back trap is (re)armed from key handlers.

RockTek RC45: the rocker right of the D-pad is **Page Up / Page Down**; the colour keys are the **small dots under the
numbers**; the four wide bars at the bottom are app **"Hot Keys"** (the box keeps them); it has an **Air Mouse mode**
(the box may then report a mouse: any arrow/OK/Page key on Android switches to remote mode during play).

Mapping: arrows walk/turn (drive/steer), OK context action (car you face / animal / TNT / jump), Page ▲▼ look (fly
up/down while flying), 🔴 break, 🟢 build (hold repeats), 🟡 Hero (horn + hop in a car), 🔵 hold run/TURBO, 1–9 blocks,
0 home, Info blast, Subtitles summon EV, Back pause + guide. `keytest.html` is a standalone button-test page.

## Testing recipe (headless Chrome at `/usr/bin/google-chrome`; node and python3 available)
1. Syntax check: `node --check` each file in `js/` and `js/maps/`, **and** concatenate them in load order (strip
   `'use strict';`) and `node --check` the result: that catches a top-level name declared twice across files.
2. Runtime: a test page in the scratchpad (never modify the real files for testing): a copy of `index.html` with
   `<base href="file:///<absolute path of the repo>/">` and a prelude `<script>` right after `<head>` that
   collects errors, seeds `Math.random` if needed, and makes `requestAnimationFrame` a no-op so the test steps the
   game itself with `update(1/60); updateHUD(); render();` (**headless virtual time does not fire rAF**).
   Every load starts on the mode chooser: call `chooseMode('pc'|'tv'|'touch')` then `hideMenu()`. Stub
   `window.confirm` (a confirm dialog blocks headless Chrome forever). Write results into a `<div id="res">`.
3. Run: `google-chrome --headless=new --no-sandbox --enable-unsafe-swiftshader --use-angle=swiftshader --window-size=1280,720 --virtual-time-budget=5000 --user-data-dir=<scratch>/prof --dump-dom file://<test.html>`
   (or `--screenshot=<png>`). Fresh `--user-data-dir` per run so localStorage starts clean. Useful sizes: 1280×720,
   844×390 phone, 960×540 TV browser. `--disable-webgl` tests the error path. Pass an Android `--user-agent` to test TV
   behaviour (dispatch `KeyboardEvent`s with `key: 'ColorF0Red'` etc. and an empty `code`).
- Ring check: an autopilot that steers toward a point 3 samples ahead on the ring centre line (rebuild it from the OSM
  ways minus `map.origin`; `buildMap().roads` has them ready), eases off before bends and reverses when stuck; expect laps to be counted, no stops
  > 1 s, the car never outside `isPlayArea`.
- A good end-to-end check: play through all the missions by teleporting the car/player to real spots (find a charger /
  boost block with `surfaceY` scans, streets via `mapLayers.street`, places via `MAP_NORNORK.pois`).
- Headless has no emoji font (emoji show as boxes in screenshots). The hero badge pulses (CSS animation).
- Verified on real hardware: runs well on an HD 6670-class PC (~110k quads/frame), the RC45 remote works in the
  VIA browser on the Android TV box, and the game works on a TCL tablet (touch).

## History
- 2026-11-26: v1 built. Touch support added; joystick replaced by an arrow D-pad; arrow keys mapped to WASD.
- 2026-11-27: Split the minified single file into `index.html` + `css/` + `js/` (behaviour verified identical).
- 2026-11-27: TV-remote one-hand mode; start screen TV / PC / Touch → controls guide → play; guide = pause screen.
- 2026-11-27: Missions + unlockable cars (event bus, car registry, progress), creatures and pets, day and night.
- 2026-11-27: Real map: Nor Nork 8th + 9th microdistricts from OpenStreetMap + SRTM (`tools/maps/build_map.py`,
  `js/maps/nornork.js`, `js/mapworld.js`), start at HayPost 0059 (Vilnius St 95), 📍 street/place line, panel/tuff/plaster
  window walls. Then, at the user's request, **only the real world was kept**: Green Hills / Desert / Snow / Moon,
  the race track, Hero HQ, stunt ramp and laps were removed; missions were rewritten for real places; animals are
  only dogs and cats. Progress v2 (v1 migrated). A scripted run completes all 15 missions.

- 2026-11-28: The world is the inside of the real Vilnius + Minsk ring road: endless laps around both districts
  (widened, smoothed ring road; hedge border; scenery behind it), lap timing (`js/laps.js`), 2 lap missions,
  🚕 Yerevan Taxi reward. Confirmed to run well on an HD 6670-class PC.
- 2026-11-28: Published as a public GitHub repo (cleaned single-commit history; README, LICENSE).
- 2026-11-30: 7th block added (second ring + connector, per-ring laps, save migration, mission 18 + 🚒); the map tool was ported from
  Python to JavaScript (`build_map.js`; output on the old data identical to the Python version, which was removed).

- 2026-11-30: Armenian / English switch (`js/i18n.js`, `js/lang/hy.js`); the car panel sits above the hotbar on TV screens.
- 2026-12-04: 5th block added as a third ring with two connectors; mission 19 unlocks a Yerevan trolleybus. Extended
  the world height to preserve northern terrain elevation.

## Ideas not yet done
- More real places (school area, grandparents' village…) via the tool, pet tricks/names, a hero sidekick, car paint
  shop, gentle/analog speed on touch, saving lit TNT, car-to-car collisions, lit windows at night, building entrances,
  a settings panel (look sensitivity, D-pad size, left-handed layout).
