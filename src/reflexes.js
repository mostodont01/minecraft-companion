import pathfinderPkg from 'mineflayer-pathfinder'
import { GoalFollowClosely } from './body.js'
import { attackDelay, decide, isThreat, pickFood, pickWeapon } from './instincts.js'

const { goals } = pathfinderPkg
const TICK = 200
const GRUDGE = 8000 // how long an attacker counts as one
const CHASE_LIMIT = 15_000
const REACH = 3
const ARMOR = { head: /_helmet$/, torso: /_chestplate$/, legs: /_leggings$/, feet: /_boots$/ }

/** Eats, fights back and runs away on its own. Outranks whatever the bot was told to do. */
export class Reflexes {
  #bot
  #body
  #log
  #attackers = new Map() // entity id -> time of its last hit
  #unreachable = new Map() // entity id -> time we gave up chasing it
  #dying = new Set() // killed mobs stay visible for a second while they fall over
  #act = null
  #target = null
  #since = 0
  #lastHit = 0
  #busy = false // in the middle of eating or changing equipment
  #swimming = false

  constructor (bot, body, log) {
    this.#bot = bot
    this.#body = body
    this.#log = log
    bot.on('entityHurt', (entity, source) => {
      if (entity === bot.entity && source && source !== bot.entity) this.#attackers.set(source.id, Date.now())
    })
    bot.on('entityDead', entity => this.#dying.add(entity.id))
    bot.on('entityGone', entity => {
      for (const memory of [this.#dying, this.#attackers, this.#unreachable]) memory.delete(entity.id)
    })
    const timer = setInterval(() => this.#tick(), TICK)
    bot.once('end', () => clearInterval(timer))
    bot.on('death', () => this.#calm())
  }

  get current () { return this.#act }

  #tick () {
    const bot = this.#bot
    if (!bot.entity || bot.health <= 0) return
    this.#swim()
    const foods = bot.registry.foodsByName
    const items = bot.inventory.items()
    const { act, threat } = decide({
      health: bot.health,
      food: bot.food,
      threats: this.#threats(),
      hasFood: pickFood(items, foods, bot.food) !== null,
      fleeing: this.#act === 'flee'
    })
    if (act === 'flee') this.#flee(threat.entity)
    else if (act === 'fight') this.#fight(threat.entity)
    else {
      if (this.#act) this.#calm()
      if (act === 'eat') this.#occupy(() => this.#eat())
      else this.#wearArmor(items)
    }
  }

  #threats () {
    const now = Date.now()
    const recent = (map, id, time) => now - (map.get(id) ?? -Infinity) < time
    const here = this.#bot.entity.position
    return Object.values(this.#bot.entities)
      .filter(e => e !== this.#bot.entity && !this.#dying.has(e.id) && e.position.distanceTo(here) < 20)
      .filter(e => isThreat(e, recent(this.#attackers, e.id, GRUDGE)))
      .map(entity => ({
        entity,
        name: entity.name,
        distance: entity.position.distanceTo(here),
        hurtUs: recent(this.#attackers, entity.id, GRUDGE),
        unreachable: recent(this.#unreachable, entity.id, CHASE_LIMIT)
      }))
  }

  #begin (act, target) {
    if (this.#act === act && this.#target === target) return false
    if (this.#act !== act) this.#log(act === 'flee' ? `Running from ${target.name}.` : `Fighting ${target.name}.`)
    this.#act = act
    this.#target = target
    this.#since = Date.now()
    this.#body.seize()
    return true
  }

  #calm () {
    this.#act = null
    this.#target = null
    this.#body.release()
  }

  #flee (entity) {
    if (!this.#begin('flee', entity) && this.#bot.pathfinder.goal) return
    this.#bot.pathfinder.setGoal(new goals.GoalInvert(new goals.GoalFollow(entity, 16)), true)
  }

  #fight (entity) {
    const bot = this.#bot
    if (this.#begin('fight', entity)) {
      bot.pathfinder.setGoal(new GoalFollowClosely(entity, 1), true)
      const weapon = pickWeapon(bot.inventory.items())
      if (weapon && bot.heldItem?.type !== weapon.type) this.#occupy(() => bot.equip(weapon, 'hand'))
    }
    if (entity.position.distanceTo(bot.entity.position) > REACH) {
      if (Date.now() - Math.max(this.#since, this.#lastHit) > CHASE_LIMIT) this.#unreachable.set(entity.id, Date.now())
      return
    }
    if (this.#busy || Date.now() - this.#lastHit < attackDelay(pickWeapon(bot.inventory.items()))) return
    this.#lastHit = Date.now()
    bot.lookAt(entity.position.offset(0, entity.height * 0.8, 0), true)
    bot.attack(entity)
  }

  async #eat () {
    const bot = this.#bot
    const food = pickFood(bot.inventory.items(), bot.registry.foodsByName, bot.food)
    if (!food) return
    this.#body.seize()
    try {
      await bot.equip(food, 'hand')
      await bot.consume()
      this.#log(`Ate ${food.displayName}.`)
    } finally {
      // A fight may have started meanwhile; then the body stays seized.
      if (!this.#act) this.#body.release()
    }
  }

  /** Puts armour on body parts that have none. */
  #wearArmor (items) {
    if (this.#busy || this.#body.seized) return
    for (const [place, pattern] of Object.entries(ARMOR)) {
      const item = items.find(i => pattern.test(i.name))
      if (item && !this.#bot.inventory.slots[this.#bot.getEquipmentDestSlot(place)]) {
        return this.#occupy(() => this.#bot.equip(item, place))
      }
    }
  }

  /** Standing still in water means sinking: keep the head up. */
  #swim () {
    const sinking = this.#bot.entity.isInWater && !this.#bot.pathfinder.goal
    if (sinking === this.#swimming) return
    this.#swimming = sinking
    this.#bot.setControlState('jump', sinking)
  }

  async #occupy (action) {
    if (this.#busy) return
    this.#busy = true
    try { await action() } catch (error) { this.#log(`Reflex failed: ${error.message}`) } finally { this.#busy = false }
  }
}
