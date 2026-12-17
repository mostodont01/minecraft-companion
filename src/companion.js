import { EventEmitter } from 'node:events'
import mineflayer from 'mineflayer'
import pathfinderPkg from 'mineflayer-pathfinder'
import { assertAllowed } from './config.js'
import { parseCommand } from './commands.js'
import { Mover } from './movement.js'
import { isPermanent, retryDelay } from './reconnect.js'

/** Keeps the bot in the world: joins, listens to chat, rejoins after a drop. Emits 'ready', 'log', 'gaveUp'. */
export class Companion extends EventEmitter {
  #config
  #attempt = 0
  #timer = null
  #leaving = false
  bot = null

  constructor (config) {
    super()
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
    let mover = null
    let problem = ''
    const say = text => bot.chat(text)

    bot.once('spawn', () => {
      this.#attempt = 0
      mover = new Mover(bot, say)
      this.#log(`In the world (Minecraft ${bot.version} or a version compatible with it).`)
      say(`Hi, I'm ${name}. Try "follow me", "come" or "stop".`)
      this.emit('ready', bot)
    })

    bot.on('chat', (username, message) => {
      if (!mover || username === bot.username || !this.#listensTo(username)) return
      const command = parseCommand(message, name)
      if (!command) return
      this.#log(`${username}: ${command}`)
      if (command === 'stop') mover.stop()
      else mover[command](username)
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
