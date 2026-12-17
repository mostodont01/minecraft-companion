// Reflexes, fetching and giving on a real server. Claude is replaced by fixed answers here.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import mineflayer from 'mineflayer'
import { Companion } from '../src/companion.js'
import { DEFAULTS } from '../src/config.js'
import { countItem } from '../src/gather.js'
import { startServer } from '../src/testserver.js'

const version = process.env.MC_VERSION ?? '1.21.10'
const port = 25598
const GROUND = -60 // first free height in the flat world
let server, rook, player, answer
const heard = []
const log = []

async function until (check, what, seconds = 30) {
  const end = Date.now() + seconds * 1000
  while (!check()) {
    if (Date.now() > end) assert.fail(`Timed out: ${what}.\nChat: ${JSON.stringify(heard)}\nLog: ${log.slice(-12).join(' | ')}`)
    await sleep(100)
  }
}
const has = (bot, item) => countItem(bot, item)
const ask = (message, decision) => { answer = { say: 'Sure.', ...decision }; player.chat(message) }
const run = (...commands) => commands.forEach(c => server.send(c))
const mobNear = name => Object.values(rook.bot.entities).find(e => e.name === name)

before(async () => {
  server = await startServer({ version, port, world: `test-fetch-${version}`, flat: true, fresh: true })
  run('gamerule doMobSpawning false', 'gamerule doDaylightCycle false', 'time set midnight', 'difficulty normal')
  player = mineflayer.createBot({ host: '127.0.0.1', port, username: 'Tester', auth: 'offline', version: false })
  player.on('chat', (from, text) => { if (from === 'Rook') heard.push(text) })
  await once(player, 'spawn')
  rook = new Companion({ ...DEFAULTS, port }, async () => answer)
  rook.on('log', text => log.push(text))
  rook.start()
  await once(rook, 'ready')
}, { timeout: 180_000 })

after(async () => {
  rook?.leave()
  player?.quit()
  await server?.stop()
})

beforeEach(async () => {
  player.chat('stop')
  run('kill @e[type=!player]', 'clear Rook', 'clear Tester', 'effect clear Rook',
    `fill -20 ${GROUND} -20 20 ${GROUND + 12} 20 air`, `fill -20 ${GROUND - 1} -20 20 ${GROUND - 1} 20 grass_block`,
    `tp Tester 0 ${GROUND} 0`, `tp Rook 3 ${GROUND} 0`, 'effect give Tester resistance 999 4 true',
    'effect give Rook instant_health 1 4 true', 'effect give Rook saturation 1 20 true')
  await sleep(2500)
  heard.length = 0
  log.length = 0
})

const plantTrees = () => run(...[[10, 8], [-10, 8], [0, -11]].map(([x, z]) => `place feature oak ${x} ${GROUND} ${z}`))

test('fights a zombie and wins', async () => {
  run('give Rook iron_sword', `summon zombie 8 ${GROUND} 0 {PersistenceRequired:1b}`)
  await until(() => mobNear('zombie'), 'zombie appears')
  await until(() => !mobNear('zombie'), 'zombie dies')
  assert.ok(rook.bot.health > 8)
})

test('runs from a creeper', async () => {
  run(`summon creeper 6 ${GROUND} 0`)
  await until(() => log.includes('Running from creeper.'), 'starts running')
  await sleep(5000)
  assert.ok(rook.bot.health > 12, `health ${rook.bot.health}`)
})

test('runs instead of fighting when health is low', async () => {
  run('give Rook iron_sword', `summon husk 10 ${GROUND} 0 {PersistenceRequired:1b}`, 'damage Rook 14')
  await until(() => log.includes('Running from husk.'), 'starts running')
  await sleep(4000)
  assert.ok(rook.bot.entity.position.distanceTo(mobNear('husk').position) > 5)
})

test('eats when hungry', async () => {
  run('give Rook bread 5', 'effect give Rook hunger 30 255 true')
  await until(() => has(rook.bot, 'bread') < 5, 'eats bread', 40)
})

test('puts on armour it is given', async () => {
  run('give Rook iron_chestplate')
  await until(() => rook.bot.inventory.slots[6]?.name === 'iron_chestplate', 'wears it')
})

test('fetches logs from trees and hands them over', { timeout: 120_000 }, async () => {
  plantTrees()
  await sleep(1000)
  ask('could you get me some wood', { action: 'fetch', item: 'oak_log', count: 7 })
  await until(() => has(player, 'oak_log') === 7, 'player gets 7 logs', 90)
  assert.ok(heard.includes('Here you go: 7 Oak Log.'))
})

test('leaves a log house alone', async () => {
  run(`fill 6 ${GROUND} 6 10 ${GROUND + 3} 10 oak_log hollow`, `setblock 8 ${GROUND} 5 crafting_table`,
    `fill -8 ${GROUND} 6 -8 ${GROUND + 3} 6 oak_log`)
  await sleep(1000)
  ask('get logs', { action: 'fetch', item: 'oak_log', count: 3 })
  await until(() => heard.some(t => /looks like part of a building/.test(t)), 'refuses')
  assert.equal(has(rook.bot, 'oak_log'), 0)
})

test('asks for a pickaxe, then uses the one it gets', { timeout: 90_000 }, async () => {
  run(`fill 8 ${GROUND} 0 10 ${GROUND + 1} 1 stone`)
  await sleep(1000)
  ask('get cobble', { action: 'fetch', item: 'cobblestone', count: 4 })
  await until(() => heard.some(t => /better tool/.test(t)), 'asks for a tool')
  run('give Rook stone_pickaxe')
  await until(() => has(rook.bot, 'stone_pickaxe'), 'has the pickaxe')
  ask('get cobble now', { action: 'fetch', item: 'cobblestone', count: 4 })
  await until(() => has(player, 'cobblestone') === 4, 'player gets the cobblestone', 60)
})

test('digs into a hill for buried stone and comes back', { timeout: 120_000 }, async () => {
  run(`fill 8 ${GROUND} -5 18 ${GROUND + 5} 5 dirt`, `fill 11 ${GROUND} -2 15 ${GROUND + 2} 2 stone`, 'give Rook stone_pickaxe')
  await sleep(1500)
  ask('cobble please', { action: 'fetch', item: 'cobblestone', count: 8 })
  await until(() => has(player, 'cobblestone') === 8, 'player gets the cobblestone', 100)
})

test('does not X-ray buried ore', async () => {
  run(`fill 8 ${GROUND} -5 18 ${GROUND + 5} 5 dirt`, `setblock 13 ${GROUND + 2} 0 iron_ore`, 'give Rook stone_pickaxe')
  await sleep(1500)
  ask('iron please', { action: 'fetch', item: 'raw_iron', count: 1 })
  await until(() => heard.some(t => /can't find any more Raw Iron/.test(t)), 'says it sees none')
})

test('carries on fetching after a fight', { timeout: 120_000 }, async () => {
  plantTrees()
  run('give Rook iron_sword')
  await sleep(1000)
  ask('wood please', { action: 'fetch', item: 'oak_log', count: 6 })
  await until(() => has(rook.bot, 'oak_log') >= 1, 'first log')
  const { x, z } = rook.bot.entity.position
  run(`summon husk ${Math.round(x) + 2} ${GROUND} ${Math.round(z)}`)
  await until(() => has(player, 'oak_log') === 6, 'player still gets 6 logs', 90)
  assert.ok(log.includes('Fighting husk.'))
})

test('"stop" ends fetching', async () => {
  plantTrees()
  await sleep(1000)
  ask('wood please', { action: 'fetch', item: 'oak_log', count: 12 })
  await until(() => has(rook.bot, 'oak_log') >= 1, 'first log')
  player.chat('stop')
  await until(() => heard.includes('Okay, staying here.'), 'stops')
  await sleep(800)
  const logs = has(rook.bot, 'oak_log')
  await sleep(4000)
  assert.equal(has(rook.bot, 'oak_log'), logs)
})

test('gives what it carries and admits what it does not have', async () => {
  run('give Rook apple 5')
  await until(() => has(rook.bot, 'apple') === 5, 'has apples')
  ask('give me 2 apples', { action: 'give', item: 'apple', count: 2 })
  await until(() => has(player, 'apple') === 2, 'player gets 2 apples')
  ask('got diamonds?', { action: 'give', item: 'diamond', count: 1 })
  await until(() => heard.includes("I don't have any Diamond."), 'says no')
})
