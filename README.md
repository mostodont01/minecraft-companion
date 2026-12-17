# minecraft-companion

A bot that joins my own Minecraft Java world as a second player. I write to it in the game chat, Claude decides what
to do, and the bot does it.

**Status:** v0.1 for Minecraft 1.21.10. **Rook** follows, talks, fetches things and looks after himself. Plan and
limits: [PLAN.md](PLAN.md).

## Use

Server on the desktop PC (reached over SSH, one-time setup with `npm run desktop -- install [world folder]`):

```sh
npm run desktop -- play          # starts the server if needed, connects, Rook joins; Ctrl+C ends it, the server stays on
npm run desktop -- stop          # saves the world and stops the server
npm run desktop -- cmd "op Me"   # any server command; also: start, status
```

Or a test server on this computer:

```sh
npm install
npm run server -- --accept-eula   # the flag accepts Minecraft's EULA, needed once; --fresh makes a new world
npm start                         # in a second terminal: Rook joins
```

In the game: Multiplayer > Direct Connection > `127.0.0.1`. Then just write in the chat:

- `follow me`, `come`, `stop`: instant, work without Claude.
- "can you get me some wood?", "bring 12 cobblestone", "give me the bread", or plain talk, in any language: Claude
  (Haiku) decides, about 3 seconds. With more players around, say his name.

What he does by himself: eats, fights monsters that come close, runs from creepers and when hurt, puts on armour.

What he won't do: dig near anything that looks built, take logs that aren't part of a tree, look for buried ores, dig
next to lava, attack players. Walking never breaks or places blocks; only fetching may: leaves in front of
a trunk, or a tunnel for stone and dirt.

Claude runs through the Claude Code login (`claude -p`, no API key) and counts towards its usage limit.
Settings (`owners`, `name`, `model`, ...) go in `config.local.json`; defaults are in [src/config.js](src/config.js).

The servers run in offline mode (accounts aren't checked), so they only listen on their own computer's `127.0.0.1`.
Don't open them to a network.

Tests: `npm test` (logic, in CI), `npm run test:server` (plays on a real server, about 6 minutes),
`npm run try:claude` (real Claude decisions).

## Idea

- **Chat → Claude → actions.** Claude gets my message and a short summary of the situation, and picks from a fixed set
  of actions (follow, come, stop, fetch, give). It never runs free-form code.
- **Reflexes are local.** Eating, fighting back and running from mobs happen in the bot itself, without waiting for
  Claude.
- **Only my own worlds.** Never public servers: the bot connects only to addresses listed in its config.

## Base

[Mineflayer](https://github.com/PrismarineJS/mineflayer) (Node.js 22+) with
[mineflayer-pathfinder](https://github.com/PrismarineJS/mineflayer-pathfinder).

**Minecraft versions:** 1.21.10 for now. Nothing is hard-coded to it, so other versions Mineflayer supports (1.8.8 to
26.1) can be tested later.
