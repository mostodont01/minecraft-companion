# Plan

## Facts checked (2026-12-17)

- The installed game is Minecraft Java **1.21.10** with Fabric; other versions can be installed any time.
- Mineflayer's tested list runs from **1.8.8 to 26.1** (28 versions) and it detects the server's version itself.
- Mineflayer 4.39.1: 1.21.10 has the same protocol (773) as 1.21.9, which is on its tested list, and its data loads.
  Joining a real 1.21.10 server works (it is detected as 1.21.9, same protocol). 26.2 and later are still open pull requests, so they don't work yet.
- mineflayer-pathfinder 2.4.5 loads, but its last release is from 2023. Following and coming work on a flat 1.21.10
  world; hills and water work too; doors are not used yet.
- Client-side mods (Sodium, Litematica...) don't matter to the bot. Server mods that add blocks, items or entities
  can break it; performance mods such as Lithium should be fine.

## Any version

Goal: the bot works on every version Mineflayer supports, old ones included.

- Version auto-detected on join, never hard-coded; a clear message when it isn't supported.
- Blocks, items and food are looked up in the data of the running version, never fixed ids or names (names changed
  in 1.13: `log` became `oak_log`...). Claude only gets names that exist in that version.
- Build on 1.21.10 first, then run the same server tests on a few versions from different eras: 1.8.8 (old combat),
  1.12.2 (last before the renaming), 1.16.5, 1.20.1, 1.21.10, 26.1. Old servers need older Java versions.

## v0.1

1. ✅ **Test server:** a script that starts a local server of a chosen version (1.21.10 first), reachable only from
   this computer.
2. ✅ **Join:** the bot connects, says hello, reconnects after a drop. Address allowlist from the first commit.
3. ✅ **Follow me / stop / come**, as plain commands without Claude. Proves the pathfinder on this version.
4. ✅ **Reflexes:** eat when hungry, fight back, run when health is low. They outrank whatever Claude asked for.
5. ✅ **Claude:** chat message + situation in, one of the fixed actions + a reply out.
6. ✅ **Fetch items:** "bring me 10 oak logs": find, dig, collect, bring, hand over.
7. (later; 1.21.10 only for now, decided 2026-12-17) **Other versions:** the server tests pass on the list above.

Tests: logic (reflex priorities, action parsing, allowlist) without a server; a join / follow test against a real
server. CI comes with the first code.

## Next

- Crafting (tools from logs and stone), so he doesn't need to be given a pickaxe.
- Exploring: walk and look for trees or visible ore instead of saying there are none nearby.
- Hunting for food, sleeping, using chests, opening doors.
- Reaching logs high up in trees (he takes what he can reach from the ground).

## Later

- Server mods.
- Rook running somewhere always on, so he is there without the laptop.

## Decided (2026-12-17)

- **Name:** Rook.
- **Claude:** `claude -p` with Haiku, on the Claude Code login (no API key; counts towards the usage limit).
- **Version:** 1.21.10 only for now.
- **Server:** on the desktop PC, not the tablet (too little RAM). It listens only on the desktop's own 127.0.0.1 and is
  reached through SSH, because TLauncher needs offline mode, which must not be open to a network.
- **Worlds:** made fresh for this, never a real world.
