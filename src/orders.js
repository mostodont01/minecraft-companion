import { GoalFollowClosely } from './body.js'
import { CantDo, countItem, gather } from './gather.js'

const FOLLOW_DISTANCE = 2

/** Carries out one order at a time; a new order replaces the old one. */
export class Orders {
  #bot
  #body
  #say
  #log
  #abort = new AbortController()
  current = 'standing around'

  constructor (bot, body, { say, log }) {
    this.#bot = bot
    this.#body = body
    this.#say = say
    this.#log = log
    bot.once('end', () => this.#abort.abort())
    bot.on('death', () => {
      const wasFollowing = this.current.startsWith('following')
      if (wasFollowing || this.#abort.signal.aborted) return
      this.#cancel()
      say('I died. Whatever I carried is lying where it happened.')
    })
  }

  /** quiet: Claude already answered in its own words. */
  follow (username, { quiet = false } = {}) {
    if (!this.#player(username)) return this.#say("I can't see you. Come closer.")
    if (!quiet) this.#say('Following you.')
    this.#start(`following ${username}`, async signal => {
      await this.#climbOut(signal)
      while (!signal.aborted) {
        // The player's entity is replaced after death or leaving view, so look it up every time.
        const entity = this.#player(username)
        const far = entity && entity.position.distanceTo(this.#bot.entity.position) > FOLLOW_DISTANCE + 1
        if (far) {
          await this.#body.goTo(new GoalFollowClosely(entity, FOLLOW_DISTANCE), signal).catch(() => {})
        }
        await pause(far ? 50 : 200, signal)
      }
    })
  }

  come (username, { quiet = false } = {}) {
    if (!this.#player(username)) return this.#say("I can't see you. Come closer.")
    if (!quiet) this.#say('Coming.')
    this.#start(`coming to ${username}`, signal => this.#approach(username, 1, signal))
  }

  stop (username, { quiet = false } = {}) {
    this.#cancel()
    if (!quiet) this.#say('Okay, staying here.')
  }

  /** Gets items (only what is missing) and hands them over. */
  fetch (username, { item, count }) {
    this.#start(`fetching ${count} ${item} for ${username}`, async signal => {
      let problem = null
      try {
        await gather({ bot: this.#bot, body: this.#body, itemName: item, count, signal, log: this.#log })
      } catch (error) {
        if (!(error instanceof CantDo)) throw error
        problem = error.message
      }
      const have = Math.min(countItem(this.#bot, item), count)
      if (problem) this.#say(have ? `${problem} I have ${have}, bringing them.` : problem)
      if (have) await this.#handOver(username, item, have, signal)
    })
  }

  /** Hands over items it already carries. */
  give (username, { item, count }) {
    const have = countItem(this.#bot, item)
    if (!have) return this.#say(`I don't have any ${this.#bot.registry.itemsByName[item].displayName}.`)
    this.#start(`giving ${item} to ${username}`, signal => this.#handOver(username, item, Math.min(count, have), signal))
  }

  async #handOver (username, item, count, signal) {
    const { displayName, id } = this.#bot.registry.itemsByName[item]
    await this.#approach(username, 2, signal)
    await this.#body.use(signal, async () => {
      const player = this.#player(username)
      if (!player) throw new CantDo("I can't see you. Come closer.")
      // At the feet: items fly 3-4 blocks when thrown level, right past the player
      await this.#bot.lookAt(player.position, true)
      await this.#bot.waitForTicks(2)
      await this.#bot.toss(id, null, count)
    })
    this.#say(`Here you go: ${count} ${displayName}.`)
  }

  async #approach (username, distance, signal) {
    await this.#climbOut(signal)
    const entity = this.#player(username)
    if (!entity) throw new CantDo("I can't see you. Come closer.")
    try {
      // Tracks the player on the way, so it ends where they are now, not where they were when asking.
      await this.#body.goTo(new GoalFollowClosely(entity, distance), signal)
    } catch {
      signal.throwIfAborted()
      throw new CantDo("I can't find a way to you.")
    }
  }

  async #climbOut (signal) {
    try {
      await this.#body.leaveTunnel(signal)
    } catch {
      signal.throwIfAborted()
      throw new CantDo("I'm stuck in the hole I dug. Can you help me out?")
    }
  }

  #player (username) {
    return this.#bot.players[username]?.entity ?? null
  }

  #cancel () {
    this.#abort.abort()
    this.current = 'standing around'
  }

  async #start (description, job) {
    this.#cancel()
    this.#abort = new AbortController()
    const { signal } = this.#abort
    this.current = description
    this.#log(`Now ${description}.`)
    try {
      await job(signal)
    } catch (error) {
      if (signal.aborted) return
      this.#say(error instanceof CantDo ? error.message : "Something went wrong, I couldn't finish that.")
      if (!(error instanceof CantDo)) this.#log(error.stack)
    }
    if (!signal.aborted) this.current = 'standing around'
  }
}

function pause (ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })
}
