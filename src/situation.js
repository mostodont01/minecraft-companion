import { isExposed, SEARCH_RANGE } from './gather.js'

// Two searches, because ground blocks are so many that they would crowd out the trees.
const GROUND = /^(dirt|grass_block|sand|red_sand|gravel|clay|stone|cobblestone|deepslate)$/
const SPECIAL = /_(log|stem|ore)$|^(pumpkin|melon|ancient_debris)$/

export function nearbyResources (bot) {
  const found = new Set()
  for (const [pattern, maxDistance, count] of [[SPECIAL, SEARCH_RANGE, 500], [GROUND, 12, 2000]]) {
    const ids = bot.registry.blocksArray.filter(b => pattern.test(b.name)).map(b => b.id)
    for (const position of bot.findBlocks({ matching: ids, maxDistance, count })) {
      const { name } = bot.blockAt(position)
      // Buried ores stay a secret: no X-ray
      if (!found.has(name) && (pattern === GROUND || isExposed(p => bot.blockAt(p), position))) found.add(name)
    }
  }
  return [...found]
}

/** What Claude needs to know, kept small. */
export function describeSituation (bot, from, { order, reflex }) {
  const here = bot.entity.position
  const player = bot.players[from]?.entity
  const inventory = {}
  for (const item of bot.inventory.items()) inventory[item.name] = (inventory[item.name] ?? 0) + item.count
  const mobs = {}
  for (const e of Object.values(bot.entities)) {
    if (e === bot.entity || e.type === 'player' || !/mobs/i.test(e.kind ?? '') || e.position.distanceTo(here) > 24) continue
    mobs[e.name] = (mobs[e.name] ?? 0) + 1
  }
  return {
    doing: reflex ? `${order}, interrupted by: ${reflex}` : order,
    health: `${Math.round(bot.health)}/20`,
    food: `${bot.food}/20`,
    time: bot.time.isDay ? 'day' : 'night',
    inventory,
    nearby: nearbyResources(bot),
    mobs,
    friend: player ? `${Math.round(player.position.distanceTo(here))} blocks away` : 'out of sight'
  }
}
