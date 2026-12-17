# Plan

## Facts checked (2026-12-17)

- The game is Minecraft Java **1.21.10** with Fabric.
- Mineflayer 4.39.1: 1.21.10 has the same protocol (773) as 1.21.9, which is on its tested list, and its data loads.
  Not yet tried against a running server. Newest on the tested list is 26.1; 26.2 and later are still open pull
  requests, so **don't update the game past what Mineflayer supports**.
- mineflayer-pathfinder 2.4.5 loads, but its last release is from 2023: test it early.
- Client-side mods (Sodium, Litematica...) don't matter to the bot. Server mods that add blocks, items or entities
  can break it; performance mods such as Lithium should be fine.

## v0.1

1. **Test server:** a local 1.21.10 server for development, reachable only from this computer.
2. **Join:** the bot connects, says hello, reconnects after a drop. Address allowlist from the first commit.
3. **Follow me / stop / come**, as plain commands without Claude. Proves the pathfinder on this version.
4. **Reflexes:** eat when hungry, fight back, run when health is low. They outrank whatever Claude asked for.
5. **Claude:** chat message + situation in, one of the fixed actions + a reply out.
6. **Fetch items:** "bring me 10 oak logs": find, dig, collect, bring, hand over.

Tests: logic (reflex priorities, action parsing, allowlist) without a server; a join / follow test against a real
server. CI comes with the first code.

## Later

- Own always-on server, with server mods; the bot runs next to it.

## Open questions

- How the bot calls Claude (Claude Code login or API key), and which model.
- A new world for testing, or a copy of an existing one.
- Where the always-on server runs: the planned machine has 2 GB RAM and a slow Atom CPU, which is very little for a
  Minecraft server. The bot alone should fit.
- The bot's name.
