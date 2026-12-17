import pathfinderPkg from 'mineflayer-pathfinder'

const { Movements, goals } = pathfinderPkg

/** GoalFollow replans only after the player moved further than the follow distance, so the bot stops twice as far away. */
export class GoalFollowClosely extends goals.GoalFollow {
  hasChanged () {
    const { x, y, z } = this.entity.position.floored()
    if (x === this.x && y === this.y && z === this.z) return false
    Object.assign(this, { x, y, z })
    return true
  }
}

/** Close enough to dig a block. Doesn't ask for a clear view: checking that took the pathfinder seconds. */
export class GoalReach extends goals.Goal {
  constructor (position, reach = 4) {
    super()
    this.center = position.offset(0.5, 0.5, 0.5)
    this.reach = reach
  }

  #distance (node) {
    return Math.hypot(node.x + 0.5 - this.center.x, node.y + 1.6 - this.center.y, node.z + 0.5 - this.center.z)
  }

  heuristic (node) { return Math.max(0, this.#distance(node) - this.reach) }
  isEnd (node) { return this.#distance(node) <= this.reach }
}

/**
 * The one place that moves the bot. Orders use goTo / dig / use; reflexes seize the body, which pauses the order,
 * and release it, after which the order carries on where it was.
 */
export class Body {
  #release = null
  #free = Promise.resolve()
  #seizures = 0
  #walking
  #tunnel = null // where it started digging, until it is back there

  constructor (bot) {
    this.bot = bot
    this.#walking = this.#movements()
    bot.pathfinder.setMovements(this.#walking)
    bot.on('death', () => { this.#tunnel = null })
  }

  /** Walking must never damage the world: no digging, no placing blocks. */
  #movements () {
    const moves = new Movements(this.bot)
    moves.canDig = false
    moves.allow1by1towers = false
    moves.scafoldingBlocks = []
    moves.maxDropDown = 3
    return moves
  }

  get seized () { return this.#release !== null }

  seize () {
    if (this.seized) return
    this.#seizures++
    this.#free = new Promise(resolve => { this.#release = resolve })
    this.bot.stopDigging()
    this.bot.pathfinder.setGoal(null)
  }

  release () {
    if (!this.seized) return
    this.bot.pathfinder.setGoal(null)
    const release = this.#release
    this.#release = null
    release()
  }

  /** Walks to the goal. Throws when there is no way, or when the signal is aborted. */
  goTo (goal, signal, seconds = 60) {
    const { pathfinder, entity } = this.bot
    return this.#run(signal, () => pathfinder.setGoal(null), async () => {
      let status = null
      const onPath = result => { status = result.status }
      this.bot.on('path_update', onPath)
      let timedOut = false
      const timer = setTimeout(() => { timedOut = true; if (!this.seized) pathfinder.setGoal(null) }, seconds * 1000)
      try {
        await pathfinder.goto(goal)
      } catch (error) {
        throw timedOut ? new Error('Took too long to get there') : error
      } finally {
        clearTimeout(timer)
        this.bot.off('path_update', onPath)
      }
      // The pathfinder also reports success when it found no path at all.
      if (status === 'noPath' && !goal.isEnd(entity.position.floored())) throw new Error('No path')
    })
  }

  /** Like goTo, but breaks blocks in the way that allowed(block) accepts. */
  async goThrough (goal, allowed, signal, seconds) {
    const moves = this.#movements()
    moves.canDig = true
    moves.dontCreateFlow = true
    moves.exclusionAreasBreak.push(block => allowed(block) ? 0 : 100)
    this.bot.pathfinder.setMovements(moves)
    try {
      await this.goTo(goal, signal, seconds)
    } finally {
      this.bot.pathfinder.setMovements(this.#walking)
    }
  }

  /** goThrough for going underground: remembers the entrance for leaveTunnel. */
  digTo (goal, allowed, signal) {
    this.#tunnel ??= { entrance: this.bot.entity.position.floored(), allowed }
    return this.goThrough(goal, allowed, signal)
  }

  /** Gets back to where the digging started; a shaft can't be left by walking alone. */
  async leaveTunnel (signal) {
    if (!this.#tunnel) return
    const { entrance: { x, y, z }, allowed } = this.#tunnel
    const out = new goals.GoalNear(x, y, z, 1)
    if (this.bot.entity.position.y < y - 0.5) {
      try {
        await this.goTo(out, signal, 20)
      } catch {
        signal.throwIfAborted()
        await this.digTo(out, allowed, signal)
      }
    }
    this.#tunnel = null
  }

  dig (block, signal) {
    return this.#run(signal, () => this.bot.stopDigging(), async () => {
      const tool = this.bot.pathfinder.bestHarvestTool(block)
      if (tool) await this.bot.equip(tool, 'hand')
      await this.bot.dig(block)
    })
  }

  /** Runs any other short action once no reflex is in the way. */
  use (signal, action) {
    return this.#run(signal, () => {}, action)
  }

  async #run (signal, cancel, action) {
    while (true) {
      await this.#free
      signal.throwIfAborted()
      const before = this.#seizures
      const onAbort = () => { if (!this.seized) cancel() }
      signal.addEventListener('abort', onAbort, { once: true })
      try {
        const result = await action()
        signal.throwIfAborted()
        return result
      } catch (error) {
        signal.throwIfAborted()
        if (this.#seizures === before) throw error
        // A reflex interrupted it: try again when the body is free.
      } finally {
        signal.removeEventListener('abort', onAbort)
      }
    }
  }
}
