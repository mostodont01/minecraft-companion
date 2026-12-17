import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import minecraftData from 'minecraft-data'
import vec3 from 'vec3'
import { buildPrompt, checkDecision, cleanSay } from '../src/brain.js'
import { canDigThrough, looksBuilt, partOfTree, safeToDig, sourcesOf } from '../src/gather.js'
import { attackDelay, decide, isThreat, pickFood, pickWeapon } from '../src/instincts.js'
import { isForUs, Listener } from '../src/listener.js'

const registry = minecraftData('1.21.9')
const v = (x, y, z) => new vec3.Vec3(x, y, z)
const calm = { health: 20, food: 20, threats: [], hasFood: true }
const mob = (name, distance, extra) => ({ name, distance, ...extra })
const act = state => decide({ ...calm, ...state }).act

test('fights what is close, ignores what is far', () => {
  assert.equal(act({}), null)
  assert.equal(act({ threats: [mob('zombie', 4)] }), 'fight')
  assert.equal(act({ threats: [mob('zombie', 9)] }), null)
  assert.equal(act({ threats: [mob('skeleton', 12, { hurtUs: true })] }), 'fight')
  assert.equal(act({ threats: [mob('skeleton', 12, { hurtUs: true, unreachable: true })] }), null)
  assert.equal(decide({ ...calm, threats: [mob('zombie', 4), mob('spider', 2)] }).threat.name, 'spider')
})

test('runs when weak and from creepers, even before fighting', () => {
  assert.equal(act({ health: 8, threats: [mob('zombie', 4)] }), 'flee')
  assert.equal(act({ threats: [mob('creeper', 4), mob('zombie', 2)] }), 'flee')
  assert.equal(act({ threats: [mob('creeper', 7)] }), null)
  assert.equal(act({ threats: [mob('creeper', 7)], fleeing: true }), 'flee')
})

test('eats when hungry, or earlier when hurt, but never in a fight', () => {
  assert.equal(act({ food: 14 }), 'eat')
  assert.equal(act({ food: 17 }), null)
  assert.equal(act({ food: 17, health: 10 }), 'eat')
  assert.equal(act({ food: 5, hasFood: false }), null)
  assert.equal(act({ food: 5, threats: [mob('zombie', 3)] }), 'fight')
})

test('players are never threats, neutral mobs only after they attack', () => {
  const entity = name => ({ name, type: registry.entitiesByName[name].type, kind: registry.entitiesByName[name].category })
  assert.ok(!isThreat({ type: 'player', name: 'player' }, true))
  assert.ok(isThreat(entity('zombie'), false))
  assert.ok(isThreat(entity('slime'), false))
  for (const name of ['enderman', 'zombified_piglin']) {
    assert.ok(!isThreat(entity(name), false))
    assert.ok(isThreat(entity(name), true))
  }
  for (const name of ['cow', 'end_crystal', 'iron_golem', 'item']) assert.ok(!isThreat(entity(name), false), name)
})

test('picks good food and the best weapon', () => {
  const items = (...names) => names.map(name => ({ name }))
  const food = (names, level = 10) => pickFood(items(...names), registry.foodsByName, level)?.name
  assert.equal(food(['bread', 'cooked_beef', 'golden_apple', 'stone']), 'cooked_beef')
  assert.equal(food(['golden_apple']), undefined)
  assert.equal(food(['rotten_flesh']), undefined)
  assert.equal(food(['rotten_flesh'], 4), 'rotten_flesh')
  assert.equal(pickWeapon(items('wooden_sword', 'iron_sword', 'diamond_axe')).name, 'iron_sword')
  assert.equal(pickWeapon(items('stone_axe', 'diamond_pickaxe')).name, 'stone_axe')
  assert.ok(attackDelay(null) < attackDelay({ name: 'iron_sword' }))
})

test('knows where items come from', () => {
  const from = name => sourcesOf(registry, registry.itemsByName[name]).map(b => b.name)
  assert.deepEqual(from('diamond'), ['diamond_ore', 'deepslate_diamond_ore'])
  assert.ok(from('cobblestone').includes('stone'))
  assert.deepEqual(from('stick'), [])
})

test('leaves buildings alone and knows a tree from a log wall', () => {
  const world = blocks => p => ({ name: blocks[`${p.x},${p.y},${p.z}`] ?? 'air' })
  assert.ok(looksBuilt(world({ '3,1,0': 'oak_door' }), v(0, 0, 0)))
  assert.ok(looksBuilt(world({ '0,0,2': 'spruce_planks' }), v(0, 0, 0)))
  assert.ok(!looksBuilt(world({ '1,0,0': 'stone', '0,1,0': 'oak_log' }), v(0, 0, 0)))
  assert.ok(partOfTree(world({ '1,5,0': 'oak_leaves' }), v(0, 0, 0)))
  assert.ok(!partOfTree(world({ '0,1,0': 'oak_log' }), v(0, 0, 0)))
})

test('breaks only the kind of block it may, and never near a building', () => {
  const may = blocks => canDigThrough(world(blocks), /_leaves$/)
  const world = blocks => p => ({ name: blocks[`${p.x},${p.y},${p.z}`] ?? 'air' })
  const leaves = { name: 'oak_leaves', position: v(0, 0, 0) }
  assert.ok(may({})(leaves))
  assert.ok(!may({})({ name: 'dirt', position: v(0, 0, 0) }))
  assert.ok(!may({ '1,0,0': 'glass' })(leaves))
})

test('never digs under its own feet or next to lava', () => {
  const air = () => ({ name: 'air' })
  assert.ok(safeToDig(air, v(1, 0, 0), v(0, 1, 0)))
  assert.ok(!safeToDig(air, v(0, 0, 0), v(0, 1, 0)))
  assert.ok(!safeToDig(p => ({ name: p.x === 2 ? 'lava' : 'air' }), v(1, 0, 0), v(0, 1, 0)))
})

test("Claude's answer is checked, never trusted", () => {
  const check = raw => checkDecision(raw, registry)
  assert.deepEqual(check({ say: 'On it.', action: 'fetch', item: 'minecraft:oak_log', count: 10 }), { say: 'On it.', action: 'fetch', item: 'oak_log', count: 10 })
  assert.equal(check({ say: '', action: 'fetch', item: 'dirt', count: 99999 }).count, 64)
  assert.equal(check({ say: '', action: 'give', item: 'dirt', count: -3 }).count, 1)
  assert.equal(check({ say: 'x', action: 'fetch', item: 'constructor' }).action, 'none')
  assert.equal(check({ say: 'x', action: 'fetch' }).action, 'none')
  assert.deepEqual(check({ say: 'hi', action: 'run_code' }), { say: 'hi', action: 'none' })
  assert.deepEqual(check(null), { say: '', action: 'none' })
})

test('fetching a block means fetching what it drops', () => {
  const fetched = item => checkDecision({ say: '', action: 'fetch', item, count: 1 }, registry).item
  assert.equal(fetched('stone'), 'cobblestone')
  assert.equal(fetched('iron_ore'), 'raw_iron')
  assert.equal(fetched('grass_block'), 'dirt')
  assert.equal(fetched('oak_log'), 'oak_log')
  assert.equal(fetched('stick'), 'stick')
  assert.equal(checkDecision({ say: '', action: 'give', item: 'stone' }, registry).item, 'stone')
})

test('chat can never become a server command', () => {
  assert.equal(cleanSay('/op Someone'), 'op Someone')
  assert.equal(cleanSay(' \n / /stop'), 'stop')
  assert.equal(cleanSay('a\nb\u00a7c'), 'a b c')
  assert.equal(cleanSay('x'.repeat(999)).length, 240)
})

test('the prompt carries the situation, the chat and the message', () => {
  const prompt = buildPrompt({ from: 'Me', message: 'more', situation: { food: '20/20' }, history: ['Me: get dirt'] })
  for (const part of ['"food":"20/20"', 'Me: get dirt', 'New message from Me: more']) assert.ok(prompt.includes(part))
})

test('listens to everything when alone with one player, to its name otherwise', () => {
  assert.ok(isForUs('get wood', 'Rook', 1))
  assert.ok(!isForUs('get wood', 'Rook', 2))
  assert.ok(isForUs('get wood, rook!', 'Rook', 2))
  assert.ok(!isForUs('rookie mistake', 'Rook', 2))
})

test('a direct command cancels what Claude is still thinking about', async () => {
  const acted = []
  const listener = new Listener({
    think: async ({ message }) => { await sleep(30); return message },
    act: (from, decision) => acted.push(decision),
    onError: assert.fail
  })
  const first = listener.hear('Me', 'get wood')
  listener.overrule()
  await first
  assert.deepEqual(acted, [])
  await listener.hear('Me', 'get dirt')
  assert.deepEqual(acted, ['get dirt'])
})

test('messages go to Claude one at a time, and an error does not stop it listening', async () => {
  const log = []
  const listener = new Listener({
    think: async ({ message, history }) => {
      log.push(`start ${message} (${history.length})`)
      await sleep(10)
      if (message === 'a') throw new Error('down')
      return message
    },
    act: (from, decision) => log.push(`did ${decision}`),
    onError: error => log.push(error.message)
  })
  const first = listener.hear('Me', 'a')
  listener.hear('Me', 'b')
  await first
  assert.deepEqual(log, ['start a (0)', 'down', 'start b (1)', 'did b'])
})
