# minecraft-companion

A bot that joins my own Minecraft Java world as a second player. I write to it in the game chat, Claude decides what
to do, and the bot does it.

**Status:** the bot, **Rook**, joins and understands "follow me", "come" and "stop". No Claude yet. See
[PLAN.md](PLAN.md).

## Use

```sh
npm install
npm run server -- --accept-eula   # local test world (1.21.10); the flag accepts Minecraft's EULA, needed once
npm start                         # in a second terminal: Rook joins
```

In the game: Multiplayer > Direct Connection > `127.0.0.1`. Then write in the chat: `follow me`, `come`, `stop`
(`rook, follow me` works too). Rook never digs or places blocks while walking.

- Another version: `npm run server -- 1.20.1`. A new world: add `--fresh`.
- The test server runs in offline mode (it doesn't check accounts), so it only accepts connections from this computer.
- Settings (`host`, `port`, `name`, `allowedHosts`, `owners`) go in `config.local.json`; defaults are in
  [src/config.js](src/config.js).
- Tests: `npm test` (logic, also in CI) and `npm run test:server` (a real server; needs the EULA accepted).

## Idea

- **Chat → Claude → actions.** Claude gets my message and a short summary of the situation, and picks from a fixed set
  of actions (follow, stop, fetch, say...). It never runs free-form code.
- **Reflexes are local.** Eating, fighting back and running from mobs happen in the bot itself, without waiting for
  Claude.
- **Only my own worlds.** Never public servers: the bot connects only to addresses listed in its config.

## Base

[Mineflayer](https://github.com/PrismarineJS/mineflayer) (Node.js 22+) with
[mineflayer-pathfinder](https://github.com/PrismarineJS/mineflayer-pathfinder).

**Minecraft versions:** the goal is every Java version Mineflayer supports, currently 1.8.8 to 26.1, detected
automatically when the bot joins. Development starts on 1.21.10.
