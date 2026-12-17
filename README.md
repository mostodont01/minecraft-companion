# minecraft-companion

A bot that joins my own Minecraft Java world as a second player. I write to it in the game chat, Claude decides what
to do, and the bot does it.

**Status:** planning, no code yet. See [PLAN.md](PLAN.md).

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
