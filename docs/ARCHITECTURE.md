# Bladerift: architecture

How the code fits together, and where to put a new hero, arena or season. The game's rules are in `DESIGN.md`, the
look of the sprites in `art/sprite-standard.md`, the release in `deploy.md`. File paths below start at the
repository root; inside a section they are shortened to the folder the section names.

## Workspaces

| Package | Role |
|---|---|
| `packages/shared` | The duel itself, in plain TypeScript with no DOM or Node API: fighters, heroes, weapons, arenas, bots, the world, the room and the wire protocol. |
| `packages/client` | The game as a PWA (Vite, Phaser 4): sessions and prediction (`src/net`), input, rendering, the match scene (`src/game`), menus and HUD in HTML (`src/ui`), sound, and the seasonal theme (`src/season`). |
| `packages/server` | Two small Node programs around the same room: `src/online.ts` (many rooms, each with a four-letter code) and `src/main.ts` (one room for a Wi-Fi, which also serves the built client). |

`tools/` holds the checks, the bot simulations and the art and audio pipelines; `art/` the sources of the sprites.

## The duel (`packages/shared/src`)

- `fighter.ts` steps one fighter by one tick, 60 a second. It reads only the fighter's state, one input command, the
  arena, the loadout and where the opponent stands, so the client can run the same step ahead of the server.
- `world.ts` holds the match: both fighters, rounds, hits, projectiles, traps and status effects. It alone decides hits.
- `room.ts` holds the people: seats, spectators, the lobby, the bot, reconnects, and the loop that steps the world and
  sends snapshots. After a match a room shows results for 15 s and then goes back to its lobby.
- `protocol.ts` is the wire format: inputs, snapshots and pings are binary, the rest is JSON.

Two rules keep it honest. Everything here must give the same result on every machine: no clock and no unseeded random
in the simulation. And gameplay state lives in `FighterState` and is listed in `STATE_KEYS`, or it is not sent and not predicted. A
change to the wire format or to the rules the client predicts raises `PROTOCOL_VERSION` (`constants.ts`); the online
server must then be released together with the client.

## Where a match runs

There is one `Room` class and it runs in three places. The client talks to it through a `Session` (`net/Session.ts`)
over one of three transports, and the rest of the client does not know which.

| Session | The room runs in | Used by |
|---|---|---|
| `local` (`net/transport.ts`) | this page | practice, arcade, survival, training, two players on one device |
| `ws` (`net/transport.ts`, `net/online.ts`) | a Node server | online matches by code, Wi-Fi duels |
| `rtc` (`net/p2p.ts`) | the host's page | an online match whose two devices reach each other directly |

A guest with a code first tries the direct link: the two pages exchange one offer and one answer through
`packages/client/public/p2p.php` and the match moves into the host's page. If there is no path between the two networks,
the guest joins through the online server. An offline match therefore uses the same messages as an online one.

## Prediction (`packages/client/src/net/NetGame.ts`)

- Your own fighter is predicted: each tick the client steps it at once and sends the command. Every snapshot carries the
  server's state of that fighter and the last command it ran; the client starts again from there and replays the rest.
  A small difference is blended out over a few frames, a large one snaps.
- The opponent is drawn a little in the past, between two snapshots. The delay follows the connection's jitter: from 2.5
  ticks up to 10, or 16 online. A local room sends every tick and the delay is 1.5.
- Each command says which tick the player was looking at. The world rewinds the defender to that tick to judge the hit,
  by at most 0.3 s (0.55 s on the online server) and never further than that player's measured delay.

## A match on screen (`packages/client/src`)

`ui/App.ts` owns the screens, the sessions and the one Phaser game. `body[data-screen]` names the screen shown. Menus are
HTML inside `#ui`; the canvas is under them and its loop sleeps while no match runs.

1. **Ahead of the match.** The lobby, a run's screens and the results fetch both heroes and the arena.
2. **Start.** Once every local session has its match, `startGameView` builds the inputs, the HUD and the scene
   (`game/GameScene.ts`), and the VS card covers the loading.
3. **The gate.** `openFight` waits until the stage is built and both fighters can be drawn. Until then `holdLocal` keeps
   the round's intro from running out, so FIGHT is never called over an empty stage. After 30 s it starts anyway. An
   online match cannot be held; there the wait is only shown.
4. **Hold.** `setHold` stops a local match and lets it go on: the room skips its ticks and the frame loop sleeps. The pause
   card, a hidden page, a phone turned upright and a controller that drops out all go through it. Online matches run on.
5. **End.** The results come 3.2 s after the last blow. The timer belongs to its session, so a match left early cannot
   end the next one. Runs (`ui/modes.ts`) go to their own screens instead and are saved by `ui/runStore.ts`.

Escape and the browser's Back both call `goBack`: in a menu it presses the visible way back, the button a controller's B
presses too (`pressBack` in `input/PadNav.ts`); in a match it opens the pause card, as a controller's Start does. For the
browser's Back, every screen but the title keeps one history entry.

## Drawing a frame

`game/pacing.ts` runs the scene on whole display frames near 60 a second, whatever the screen's rate. Each frame the
scene steps the simulation as often as time requires (at most five ticks), takes the drawable fighters from `NetGame`, turns
new events into effects and sound, and moves the camera (`game/camera.ts`, a pure function with its own tests).

What is in front of what is set by depth:

| Depth | What |
|---|---|
| -20 to -18 | back wall, floor strips, stains and light on them (`render/arena.ts`) |
| -2 to -1 | ledges, blocks, side walls |
| 7 to 8 | shadows, haze and falling things behind the fighters (`render/stageFx`), traps |
| 9 to 11 | fighters (`render/spriteFighter.ts`) |
| 12.5 | the light map, multiplied over all of the above (`render/lighting.ts`) |
| 13 and up | glowing dust, projectiles, slashes, sparks and words |

- **Fighters** are sprite atlases; `render/spriteAnim.ts` picks the frame from the move's own timing, so the strike on
  screen is the tick that can hit. A hero whose atlas failed to download is drawn by the older pixel rig (`render/pixel.ts`).
- **Effects** come from PixelFX (`vendor/pixelfx`) and are painted by code. The common ones are baked into sheets while
  the menus are up (`render/prebake.ts`), the others a little each frame.
- **Low graphics** drops the air glow and most particles. Reduced motion stills the seasonal theme.

## Art on the device

The app's own files are precached by the service worker (`packages/client/vite.config.ts`). The large pictures are not;
a match brings what it needs, and the worker keeps it.

| Art | Loaded by | Kept in cache | Freed from memory |
|---|---|---|---|
| Hero atlases | `render/atlasStore.ts` | `bladerift-fighters` | heroes not in the coming match |
| Arena walls, floors, ledges; cut-ins | `render/arenaArt.ts`, `render/artUrl.ts` | `bladerift-art` | arenas other than the coming one |
| Music, voices, sounds | `audio/` | `bladerift-audio` | |
| Seasonal theme | `season/season.ts` | `bladerift-season` | |

- Addresses of large pictures end in `?r=` and a hash of the content, so a kept copy is never asked for again and a changed picture is a
  new address. `render/atlasRevs.json` holds the atlases' (written by `tools/sprites/revs.py`); the build works out the
  arenas' and cut-ins'. Tests compare both with the files.
- The hall is precached, so a duel there needs no connection once its heroes are on the device.
- After the first finished match, the title fetches the other heroes and arenas in the background, unless the connection
  is slow or metered (`warmDevice`).

## The seasonal theme (`packages/client/src/season`)

`season.ts` is always loaded and small. It knows the dates (1 December through 5 January, by the device's clock), the
player's switch and the `?xmas=1` / `?xmas=0` override. The theme itself is a separate chunk, `xmas.ts`, fetched when a
screen or an arena is first dressed. Out of season nobody downloads it.

- `dress(screen, 'title' | 'win')` decorates a screen just drawn and returns the function that takes it all off again.
  `App.show` calls the first, `App.teardown` the second. A page left open past the last day goes plain by itself.
- `arenaSeason()` gives `render/arena.ts` two things: `dressed`, which paints garlands and snow into a copy of an arena
  picture (texture keys ending in `-x`), and `stageSnow`, the snow in the air behind the fighters.
- If the theme's code has not arrived, or cannot be loaded, the screen or match is a plain one.

It is paint only. It never touches `packages/shared`, the platforms or the hit boxes, and draws nothing in front of a fighter.

## Adding a hero

1. `packages/shared/src/heroes.ts`: the `HEROES` entry, and the hero's place in the tables beside it (`HERO_WEAPON` if the
   weapon is not the class's, `STANCE_WEAPON`, `HERO_TUNE`, `WEAPON_LOOKS`, `STANCE_LOOKS`). New weapons and the special go into
   `weapons.ts`, a new Rift Art into `classes.ts`. Skill N belongs to hero N.
2. Sprites: `art/characters/<id>/character.json`, then `tools/sprites/gen.mjs`, `tools/sprites/process.py` and
   `tools/sprites/revs.py`. See `art/sprite-standard.md`.
3. `packages/client/src`: the folder name in `SPRITE_IDS` (`render/atlasStore.ts`), the fallback model
   (`render/models/index.ts`), the energy colours (`render/fxmap.ts`), the dodge's sound (`audio/Sfx.ts`), the icons
   (`ui/icons.ts`) and the move list (`ui/movelists/`, described in its README).
4. Run `npm run check`. The simulations play the new hero against every other: each attack must be parryable, no press
   may be lost, and its win rate must land between 40 and 60 %. The hero's number goes over the wire, so raise
   `PROTOCOL_VERSION`.

## Adding an arena

1. `packages/shared/src/arena.ts`: a new `ArenaTheme` and the `ARENAS` entry (size, platforms, blocks, spawns).
2. Pictures: prompts in `tools/arena/gen.mjs`, then `tools/arena/install.py`, which writes the wall, floor, ledge and
   lobby thumbnail and the lamp positions (`packages/client/src/render/arenaLights.json`).
3. `packages/client/src/render/arena.ts`: the theme's light, colours and window shafts (`LOOK`, `STONE`, `BEAMS`), and its
   moving parts as a module in `render/stageFx/`, listed in `STAGE_FX`.
4. Music: a `stage-<theme>` track in `tools/audio/plan.json`, credited in `LICENSES.md`.
5. Optional: its Christmas dress in `season/xmasArena.ts`. Without one it stays plain.

## Adding a season

`season.ts` knows one season. For a second, turn `SEASON` into a list and let each entry name its own chunk; the callers
(`dress`, `arenaSeason`, `festive`) can stay as they are. A theme exports `title`, `win`, `dressed` and `stageSnow`. Then
add its chunk to `globIgnores` and to the season cache in `packages/client/vite.config.ts`, so that it is not precached for everyone.

## Checks

`npm run check` is the gate, and CI runs it: repository rules, types (the client's tests included), unit tests, the bot simulations
and a production build. `npm run check:ui` drives the game in a browser: touch controls, layouts and match flow. The
README lists what each tool proves.
