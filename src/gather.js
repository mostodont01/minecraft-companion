import pathfinderPkg from 'mineflayer-pathfinder'
import { GoalReach } from './body.js'

const { goals } = pathfinderPkg
const TREE = /_(log|stem)$/
const LEAVES = /_leaves$|wart_block$/
export const SEARCH_RANGE = 48
const BUILT = /planks|_door$|_bed$|glass|chest|barrel|furnace|smoker|crafting_table|bookshelf|_stairs$|_slab$|_fence|torch$|lantern|_wool$|_carpet$|bricks$|ladder|_sign$|concrete|terracotta$|_rail$|^rail$|redstone_(wire|lamp|torch)|repeater|comparator|piston|hopper|observer|scaffolding/
// Ground it may dig through, and look for while buried. Ores are not here: only visible ones count (no X-ray).
const GROUND = /^(stone|dirt|grass_block|coarse_dirt|podzol|deepslate|tuff|andesite|diorite|granite|cobblestone|sand|red_sand|sandstone|gravel|clay|snow|snow_block)$/
const DIG_DEPTH = 12
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]

/** A failure worth telling the player about in chat. */
export class CantDo extends Error {}

export const countItem = (bot, name) => bot.inventory.items().filter(i => i.name === name).reduce((sum, i) => sum + i.count, 0)

/** Blocks that give this item when dug. */
export const sourcesOf = (registry, item) => registry.blocksArray.filter(b => b.drops?.includes(item.id))

export const isExposed = (blockAt, position) =>
  SIDES.some(([x, y, z]) => blockAt(position.offset(x, y, z))?.boundingBox === 'empty')

/** Looks for signs of a building around a position, so fetching logs doesn't eat someone's house. */
export function looksBuilt (blockAt, position, radius = 4) {
  for (let x = -radius; x <= radius; x++) {
    for (let y = -radius; y <= radius; y++) {
      for (let z = -radius; z <= radius; z++) {
        if (BUILT.test(blockAt(position.offset(x, y, z))?.name ?? '')) return true
      }
    }
  }
  return false
}

/** A log counts as a tree only with leaves above or around it. */
export function partOfTree (blockAt, position) {
  for (let y = 0; y <= 8; y++) {
    for (let x = -2; x <= 2; x++) {
      for (let z = -2; z <= 2; z++) {
        if (LEAVES.test(blockAt(position.offset(x, y, z))?.name ?? '')) return true
      }
    }
  }
  return false
}

export function safeToDig (blockAt, position, feet) {
  // Not the block we stand on, and nothing that holds back lava
  if (position.equals(feet.offset(0, -1, 0))) return false
  return SIDES.every(([x, y, z]) => blockAt(position.offset(x, y, z))?.name !== 'lava')
}

/** Which blocks it may break on the way: natural ones matching the pattern, away from buildings and lava. Remembers answers, the pathfinder asks a lot. */
export function canDigThrough (blockAt, pattern) {
  const known = new Map()
  return block => {
    const key = `${block.position} ${block.name}`
    if (!known.has(key)) {
      known.set(key, pattern.test(block.name) && !looksBuilt(blockAt, block.position, 2) &&
        safeToDig(blockAt, block.position, block.position))
    }
    return known.get(key)
  }
}

/** Digs and collects until `count` of the item are in the inventory. */
export async function gather ({ bot, body, itemName, count, signal, log = () => {} }) {
  const item = bot.registry.itemsByName[itemName]
  const sources = sourcesOf(bot.registry, item)
  if (!sources.length) throw new CantDo(`I don't know how to get ${item.displayName}. I can only dig things up.`)
  const ids = sources.map(b => b.id)
  const blockAt = position => bot.blockAt(position)
  const mayDig = canDigThrough(blockAt, GROUND)
  const mayClear = canDigThrough(blockAt, LEAVES)
  const skip = new Set()
  const deadline = Date.now() + 10 * 60_000
  let needsTool = false
  let protectedSeen = false

  // Nearest visible block first; buried ground only when nothing is visible.
  const next = () => pick(false) ?? pick(true)
  const pick = buried => {
    const feet = bot.entity.position.floored()
    for (const position of bot.findBlocks({ matching: ids, maxDistance: SEARCH_RANGE, count: 400 })) {
      if (skip.has(String(position))) continue
      const block = blockAt(position)
      if (buried ? !GROUND.test(block.name) || feet.y - position.y > DIG_DEPTH : !isExposed(blockAt, position)) continue
      if (!safeToDig(blockAt, position, feet)) continue
      if (block.harvestTools && !bot.inventory.items().some(i => block.harvestTools[i.type])) {
        needsTool = true
        continue
      }
      if (looksBuilt(blockAt, position) || (TREE.test(block.name) && !partOfTree(blockAt, position))) {
        protectedSeen = true
        skip.add(String(position))
        continue
      }
      return { block, buried }
    }
    return null
  }

  while (countItem(bot, itemName) < count) {
    signal.throwIfAborted()
    if (Date.now() > deadline) throw new CantDo('This takes too long, I give up.')
    const target = next()
    if (!target) {
      if (needsTool) throw new CantDo(`I need a better tool for ${item.displayName}. Can you give me one?`)
      if (protectedSeen) throw new CantDo(`The only ${item.displayName} I can reach looks like part of a building, so I left it.`)
      throw new CantDo(`I can't find any more ${item.displayName} I could reach around here.`)
    }
    const { block, buried } = target
    // Leaves of short trees hang in front of the trunk
    const walk = TREE.test(block.name)
      ? (goal, signal, seconds) => body.goThrough(goal, mayClear, signal, seconds)
      : (goal, signal, seconds) => body.goTo(goal, signal, seconds)
    const { x, y, z } = block.position
    try {
      if (buried) await body.digTo(new goals.GoalGetToBlock(x, y, z), mayDig, signal)
      else await walk(new GoalReach(block.position), signal, 30)
      if (blockAt(block.position)?.type !== block.type) continue
      await body.dig(block, signal)
      await pickUp({ bot, walk, itemName, near: block.position, signal })
    } catch (error) {
      signal.throwIfAborted()
      log(`Skipping ${block.name} at ${block.position}: ${error.message}`)
      skip.add(String(block.position))
    }
  }
}

async function pickUp ({ bot, walk, itemName, near, signal }) {
  await bot.waitForTicks(6) // the drop needs a moment to appear and fall
  const tried = new Set()
  while (true) {
    const drop = bot.nearestEntity(e => e.name === 'item' && !tried.has(e.id) &&
      e.position.distanceTo(near) < 7 && e.getDroppedItem()?.name === itemName)
    if (!drop) return
    tried.add(drop.id)
    const { x, y, z } = drop.position
    try {
      await walk(new goals.GoalNear(x, y, z, 1), signal, 10)
      await bot.waitForTicks(6)
    } catch { signal.throwIfAborted() }
  }
}
