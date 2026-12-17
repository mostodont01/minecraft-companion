import pathfinderPkg from 'mineflayer-pathfinder'

const { Movements, goals } = pathfinderPkg
const FOLLOW_DISTANCE = 2

/** GoalFollow replans only after the player moved further than the follow distance, so the bot stops twice as far away. */
class GoalFollowClosely extends goals.GoalFollow {
  hasChanged () {
    const { x, y, z } = this.entity.position.floored()
    if (x === this.x && y === this.y && z === this.z) return false
    Object.assign(this, { x, y, z })
    return true
  }
}

/** Follow / come / stop for one connected bot. `say` sends a chat message. */
export class Mover {
  #bot
  #say
  #following = null // { username, entity }
  #job = 0 // goes up with every new order, so an old "come" knows it was replaced

  constructor (bot, say) {
    this.#bot = bot
    this.#say = say
    const moves = new Movements(bot)
    // Walking must never damage the world: no digging, no placing blocks.
    moves.canDig = false
    moves.allow1by1towers = false
    moves.scafoldingBlocks = []
    bot.pathfinder.setMovements(moves)
    // The player's entity is replaced after death, teleport or leaving view: pick up the new one.
    const timer = setInterval(() => this.#refresh(), 500)
    bot.once('end', () => clearInterval(timer))
  }

  follow (username) {
    if (!this.#entity(username)) return this.#say("I can't see you. Come closer.")
    this.#job++
    this.#following = { username, entity: null }
    this.#refresh()
    this.#say('Following you.')
  }

  async come (username) {
    const entity = this.#entity(username)
    if (!entity) return this.#say("I can't see you. Come closer.")
    this.#following = null
    const job = ++this.#job
    this.#say('Coming.')
    try {
      // Tracks the player on the way, so it ends where they are now, not where they were when asking.
      await this.#bot.pathfinder.goto(new GoalFollowClosely(entity, 1))
    } catch {
      if (job === this.#job) this.#say("I can't find a way to you.")
    }
  }

  stop () {
    this.#job++
    this.#following = null
    this.#bot.pathfinder.setGoal(null)
    this.#say('Okay, staying here.')
  }

  #entity (username) {
    return this.#bot.players[username]?.entity ?? null
  }

  #refresh () {
    if (!this.#following) return
    const entity = this.#entity(this.#following.username)
    if (!entity || entity === this.#following.entity) return
    this.#following.entity = entity
    this.#bot.pathfinder.setGoal(new GoalFollowClosely(entity, FOLLOW_DISTANCE), true)
  }
}
