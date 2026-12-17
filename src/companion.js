import { EventEmitter } from 'node:events'
import mineflayer from 'mineflayer'
import pathfinderPkg from 'mineflayer-pathfinder'
import { assertAllowed } from './config.js'
import { parseCommand } from './commands.js'
import { Body } from './body.js'
import { askClaude, buildPrompt, checkDecision, cleanSay } from './brain.js'
import { isForUs, Listener } from './listener.js'
import { Orders } from './orders.js'
import { Reflexes } from './reflexes.js'
import { describeSituation } from './situation.js'
import { isPermanent, retryDelay } from './reconnect.js'

/** Keeps the bot in the world: joins, listens to chat, rejoins after a drop. Emits 'ready', 'log', 'gaveUp'. */
export class Companion extends EventEmitter {
  #config
  #ask
  #attempt = 0
  #timer = null
  #leaving = false
  bot = null

  /** ask(prompt) returns Claude's raw decision; tests pass their own. */
  constructor (config, ask = prompt => askClaude({ name: config.name, model: config.model, prompt })) {
    super()
    this.#ask = ask
    assertAllowed(config)
    this.#config = config
  }

  start () {
    const { host, port, name } = this.#config
    this.#log(`Joining ${host}:${port} as ${name}...`)
    // version: false = ask the server which version it runs
    const bot = mineflayer.createBot({ host, port, username: name, auth: 'offline', version: false, logErrors: false })
    this.bot = bot
    bot.loadPlugin(pathfinderPkg.pathfinder)
    let problem = ''

    bot.once('spawn', () => {
      this.#attempt = 0
      this.#log(`In the world (Minecraft ${bot.version} or a version compatible with it).`)
      this.#live(bot)
      this.emit('ready', bot)
    })

    bot.on('kicked', reason => { problem = `kicked: ${typeof reason === 'string' ? reason : JSON.stringify(reason)}` })
    bot.on('error', error => {
      problem = error.message || error.code || String(error)
      // Some errors come before there is a connection to close, so 'end' would never follow.
      bot.end()
    })
    bot.once('end', reason => this.#ended(problem || reason))
  }

  leave () {
    this.#leaving = true
    clearTimeout(this.#timer)
    // quit() only exists once the bot is connected
    if (this.bot?.quit) this.bot.quit()
    else this.bot?.end()
  }

  /** Wires up one connected bot: body, reflexes, orders and ears. */
  #live (bot) {
    const { name } = this.#config
    const log = text => this.#log(text)
    const say = text => {
      const line = cleanSay(text)
      if (!line) return
      listener.remember(name, line)
      bot.chat(line)
    }
    const body = new Body(bot)
    const reflexes = new Reflexes(bot, body, log)
    const orders = new Orders(bot, body, { say, log })
    const listener = new Listener({
      think: async ({ from, message, history }) => {
        const situation = describeSituation(bot, from, { order: orders.current, reflex: reflexes.current })
        return checkDecision(await this.#ask(buildPrompt({ from, message, situation, history })), bot.registry)
      },
      act: (from, decision) => {
        if (this.bot !== bot) return
        log(`Claude: ${JSON.stringify(decision)}`)
        say(decision.say)
        if (decision.action !== 'none') orders[decision.action](from, { ...decision, quiet: true })
      },
      onError: error => {
        log(error.message)
        if (this.bot === bot) say('My head is empty right now. "follow me", "come" and "stop" still work.')
      }
    })

    bot.on('chat', (username, message) => {
      if (username === bot.username || !this.#listensTo(username)) return
      const command = parseCommand(message, name)
      if (command) {
        listener.overrule()
        listener.remember(username, message)
        orders[command](username)
      } else if (isForUs(message, name, Object.keys(bot.players).length - 1)) {
        listener.hear(username, message)
      }
    })
    say(`Hi, I'm ${name}. Tell me what you need.`)
  }

  #listensTo (username) {
    const { owners } = this.#config
    return owners.length === 0 || owners.includes(username)
  }

  #ended (reason) {
    if (this.#leaving) return this.#log('Left the world.')
    if (isPermanent(reason)) {
      this.#log(`Can't join: ${reason}. Rook supports Minecraft ${mineflayer.oldestSupportedVersion} to ${mineflayer.latestSupportedVersion}.`)
      return this.emit('gaveUp', reason)
    }
    const delay = retryDelay(this.#attempt++)
    this.#log(`Disconnected (${reason}). Trying again in ${delay} s.`)
    this.#timer = setTimeout(() => this.start(), delay * 1000)
  }

  #log (text) { this.emit('log', text) }
}
