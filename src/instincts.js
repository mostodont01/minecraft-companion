// Pure decisions of the reflexes, without a bot, so they can be tested on their own.

const NEVER_FIGHT = new Set(['creeper', 'warden', 'iron_golem', 'wither', 'ravager'])
// Harmless until provoked
const NEUTRAL = new Set(['enderman', 'zombified_piglin', 'piglin'])
const BAD_FOOD = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken', 'suspicious_stew', 'chorus_fruit'])
const PRECIOUS_FOOD = new Set(['golden_apple', 'enchanted_golden_apple', 'golden_carrot'])
const MATERIALS = ['golden', 'wooden', 'stone', 'copper', 'iron', 'diamond', 'netherite']

export const LOW_HEALTH = 8
const FIGHT_RANGE = 5
const GRUDGE_RANGE = 16

/** Is this entity dangerous? hurtUs: it damaged the bot a moment ago. Players never are. */
export function isThreat (entity, hurtUs) {
  if (entity.type === 'player') return false
  if (hurtUs) return true
  return entity.kind === 'Hostile mobs' && entity.type !== 'other' && !NEUTRAL.has(entity.name) && entity.name !== 'strider'
}

/**
 * threats: [{ name, distance, hurtUs, unreachable }]. Returns { act: 'flee' | 'fight' | 'eat' | null, threat }.
 * fleeing: already running away, so keep going a bit further before calm returns.
 */
export function decide ({ health, food, threats, hasFood, fleeing = false }) {
  const near = [...threats].sort((a, b) => a.distance - b.distance)
  const more = fleeing ? 4 : 0

  const deadly = near.find(t => NEVER_FIGHT.has(t.name) && t.distance < (t.name === 'warden' ? 16 : 6) + more)
  if (deadly) return { act: 'flee', threat: deadly }

  if (health <= LOW_HEALTH) {
    const any = near.find(t => t.distance < 10 + more)
    if (any) return { act: 'flee', threat: any }
  }
  const enemy = near.find(t => !NEVER_FIGHT.has(t.name) && !t.unreachable &&
    t.distance < (t.hurtUs ? GRUDGE_RANGE : FIGHT_RANGE))
  if (enemy) return { act: 'fight', threat: enemy }

  // Health comes back only with a nearly full food bar, so eat earlier when hurt.
  if (hasFood && (food <= 14 || (health <= 14 && food < 18))) return { act: 'eat', threat: null }
  return { act: null, threat: null }
}

/** Best thing to eat out of inventory items, or null. Bad food only when starving, precious food never. */
export function pickFood (items, foodsByName, food) {
  const edible = items.filter(i => foodsByName[i.name] && !PRECIOUS_FOOD.has(i.name))
  const good = edible.filter(i => !BAD_FOOD.has(i.name))
  const value = item => foodsByName[item.name].foodPoints + (foodsByName[item.name].saturation ?? 0)
  if (good.length) return good.sort((a, b) => value(b) - value(a))[0]
  return food <= 6 ? edible.find(i => i.name === 'rotten_flesh') ?? null : null
}

const rank = name => MATERIALS.findIndex(m => name.startsWith(m + '_'))

/** Best sword, otherwise best axe, otherwise null (fists). */
export function pickWeapon (items) {
  for (const kind of ['_sword', '_axe']) {
    const found = items.filter(i => i.name.endsWith(kind)).sort((a, b) => rank(b.name) - rank(a.name))
    if (found.length) return found[0]
  }
  return null
}

/** Milliseconds between full-strength hits. */
export function attackDelay (weapon) {
  if (weapon?.name.endsWith('_sword')) return 650
  return weapon ? 1250 : 300
}
