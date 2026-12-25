# Bladerift: design

A light web game in which **two players fight each other** in side-view arenas: online by code, on one Wi-Fi, on one
device, or against a bot. This page says what the game is and the rules its screens follow. How it is built is in
`ARCHITECTURE.md`.

## Where it comes from

The starting point was a five-second phone recording of a painted side-view action platformer, played in landscape.
Bladerift takes its form from it (stick on the left, a cluster of buttons on the right, wide melee slashes, a dodge that goes
through attacks, a flask with few uses, painted backdrops) and nothing else: no characters, art, names or levels. The
pace and weight of the hits follow the measurements in `feel/mugen-reference.md`.

## A match

1. Choose a **hero**. The hero brings everything with it: class, weapon, second weapon, skill, dodge and Rift Art. There is nothing
   else to equip.
2. Win **two rounds** (the lobby sets 1, 2 or 3). A round lasts 90, 120 or 180 seconds; when time runs out, the
   higher share of health wins.
3. The Rift gauge carries over from round to round. Health and the flask do not.
4. Results, then a rematch, the lobby or the main menu.

## Heroes

Fourteen, named after figures from legend and history, in eight classes. The class sets health, speed, damage and how
often one may dodge; a small per-hero tune sets, say, Jack apart from Humbaba. Designs, art and ability names are original:
no hero copies another game's or show's version of the same figure.

## Actions

Every screen, tile, key strip and page uses these names, and no others.

| Action | What it does |
|---|---|
| **Light** | Quick strikes that chain. Down + Light launches. |
| **Heavy** | The strong strike; some weapons hold it to charge. In the air, a plunge. Toward a close opponent, a throw. |
| **Skill** | The hero's own special, on a cooldown. |
| **Jump** | Again in the air; off walls; up from a ledge. Down + Jump drops through one. |
| **Dodge** | Briefly untouchable, through the opponent too. In the air, a dash. |
| **Block** | Held, it guards the front for a little damage. Pressed just before a hit, a **perfect block** parries it. |
| **Stance** | Draws the hero's second weapon, with its own moves, made for the range the first one lacks. |
| **Heal** | One flask a round. A hit while drinking spills it. |
| **Rift Art** | With the gauge full, the hero's great move. From half, the **EX**: a stronger Skill. |

The keys and controller buttons are in the README; `packages/client/src/input/Controls.ts` is where they are set.

## Fairness

- Every attack can be parried; only a throw gets through a perfect block, and a throw can be broken.
- No infinite combos: each further hit does less, and the tenth breaks the combo.
- No press is lost: one made a little early is remembered.
- Between equal bots, over all pairings, every hero wins between 40 and 60 % of its rounds.

Those are not wishes. `npm run check` plays them out and fails when one no longer holds.

## Arenas

| Arena | Character |
|---|---|
| Throne Hall | Candlelight, two balconies, a high gallery, a pillar at each end |
| Moonlit Bridge | Open deck, two side ledges, a high perch in the middle |
| Ember Keep | A battlement in the middle of the yard, long wall and lookout above it |
| Sunken Crypt | The smallest: a tomb in the centre, little room to run |
| Mistwood Grove | The widest and tallest, for archers and lancers |

Walls close every arena; nobody falls out. Ledges are one-way.

## Modes

- **Arcade**: seven fights, the last one a boss, three continues.
- **Survival**: one bot after another; health carries over, with a little back after each win.
- **Practice**, **Training** (a dummy that stands, blocks or fights, input display, endless gauge) and **2 players**.
- **Play online** by code, and a **Wi-Fi duel** when a computer in the house runs the host.

An arcade or survival run is saved as each fight starts and ends. It can be put down at any time and waits on the title. Only
"End run" gives it up, and that asks first. Leaving a fight counts as losing it.

## Rules for the screens

- **One gold button a screen**, the thing most players came for: Arcade, Fight!, Keep fighting, Rematch. The rest is quiet.
- Dark violet panels. Lilita One for names and buttons, Nunito for everything else.
- Nothing to tap is smaller than 44 px (36 px in the training list); no text under 11 px, no running text under 12 px;
  contrast at least 4.5 : 1.
- **Back never destroys anything.** Escape and the browser's Back go one step back in the menus, like a controller's B, and
  open the pause card in a match, like its Start. What cannot be undone asks first.
- **The player comes first.** A local match stops when the page is hidden, the phone is turned upright, a controller drops
  out or a card is open. It never starts before both fighters can be seen.
- Menus work upright and sideways. Only a match asks to turn the device.
- Fighters stay clear of the thumbs: the camera keeps both out from under the touch cluster.
- Show the device in hand: keys to a keyboard, tiles to a touch screen, buttons to a controller.
- No damage numbers in the fight; health bars, hit-stop, sparks and sound carry a hit. Training shows the numbers.
- Say it in words a new player knows, and say what happens next ("Counts as a loss").

## Christmas

From 1 December through 5 January the title, the arenas and the screen after a win are dressed. It is decoration with
limits: nothing in front of a fighter, no white over the sparks, nothing on the HUD, no change to platforms or hits. It
is drawn in code, ends by itself, and Settings switches it off.
