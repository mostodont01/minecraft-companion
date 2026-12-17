#!/usr/bin/env node
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Companion } from '../src/companion.js'
import { loadConfig } from '../src/config.js'
import { Desktop } from '../src/desktop.js'

const HELP = `npm run desktop -- <command>

play              start the server if needed, connect this computer to it and let Rook join; Ctrl+C ends that,
                  the server keeps running
start | stop      start, or save and stop the server
status            is it running, and who is there
cmd "<command>"   run a server command, e.g. cmd "op YourName"
install [world]   first-time setup; world = folder of an existing world to copy there`

const { positionals: [action, argument] } = parseArgs({ allowPositionals: true })
const config = loadConfig(path.join(import.meta.dirname, '..', 'config.local.json'))
const desktop = new Desktop(config.desktop)
const log = text => console.log(text)

const actions = {
  async install () {
    await desktop.install({ world: argument, log })
    log('Installed.')
  },
  async start () {
    log('Starting the server on the desktop...')
    await desktop.start()
    log('It is running.')
  },
  async status () {
    if (!desktop.running()) return log('The server is not running.')
    await desktop.connect()
    log(await desktop.command('list'))
  },
  async stop () {
    if (!desktop.running()) return log('The server is not running.')
    await desktop.connect()
    await desktop.stop()
    log('World saved, server stopped.')
  },
  async cmd () {
    if (!argument) throw new Error('Which command? For example: npm run desktop -- cmd "time set day"')
    await desktop.connect()
    log(await desktop.command(argument) || 'Done.')
  },
  async play () {
    await actions.start()
    let tunnel = await desktop.connect()
    log('In the game: Multiplayer > Direct Connection > 127.0.0.1')
    const rook = new Companion({ ...config, host: '127.0.0.1', port: 25565 })
    let leaving = false
    const watch = () => tunnel.once('exit', async () => {
      while (!leaving) {
        log('Lost the desktop, reconnecting...')
        try {
          tunnel = await desktop.connect()
          return watch()
        } catch (error) {
          desktop.disconnect()
          log(error.message)
          await new Promise(resolve => setTimeout(resolve, 5000))
        }
      }
    })
    watch()
    rook.on('log', log)
    rook.start()
    await new Promise(resolve => {
      rook.once('gaveUp', resolve)
      process.once('SIGINT', resolve)
    })
    leaving = true
    rook.leave()
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}

if (!Object.hasOwn(actions, action ?? '')) {
  console.log(HELP)
  process.exit(action ? 1 : 0)
}
let code = 0
try { await actions[action]() } catch (error) { console.error(error.message); code = 1 }
desktop.disconnect()
process.exit(code)
