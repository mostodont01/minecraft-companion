// Runs against a real server: npm run test:server (MC_VERSION=1.20.1 for another version)
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import mineflayer from 'mineflayer'
import minecraftData from 'minecraft-data'
import { Companion } from '../src/companion.js'
import { DEFAULTS } from '../src/config.js'
import { startServer } from '../src/testserver.js'

const version = process.env.MC_VERSION ?? '1.21.10'
const port = 25599
const protocol = minecraftData(version).version.version
let server, rook, player
const heard = []

async function until (check, what, seconds = 20) {
  const end = Date.now() + seconds * 1000
  while (!check()) {
    if (Date.now() > end) assert.fail(`Timed out: ${what}. Chat: ${JSON.stringify(heard)}`)
    await sleep(100)
  }
}
const distance = () => rook.bot.entity.position.distanceTo(player.entity.position)
const teleport = (name, x, z) => server.send(`tp ${name} ${x} ~ ${z}`)

before(async () => {
  server = await startServer({ version, port, world: `test-${version}`, flat: true, peaceful: true, fresh: true })
  player = mineflayer.createBot({ host: '127.0.0.1', port, username: 'Tester', auth: 'offline', version: false })
  player.on('chat', (from, text) => { if (from === 'Rook') heard.push(text) })
  await once(player, 'spawn')
  rook = new Companion({ ...DEFAULTS, port }, async () => ({ say: '', action: 'none' }))
  rook.start()
  await once(rook, 'ready')
}, { timeout: 180_000 })

after(async () => {
  rook?.leave()
  player?.quit()
  await server?.stop()
})

test('joins with the detected version and says hello', async () => {
  // Versions with the same protocol look identical from outside: 1.21.10 is detected as 1.21.9.
  assert.equal(rook.bot.protocolVersion, protocol)
  await until(() => heard.some(t => t.startsWith("Hi, I'm Rook")), 'hello')
})

test('comes once, then stays', async () => {
  teleport('Tester', 0, 0)
  teleport('Rook', 15, 0)
  await until(() => rook.bot.players.Tester?.entity && distance() > 12, 'teleports')
  player.chat('rook come here')
  await until(() => distance() < 12, 'Rook sets off')
  teleport('Tester', 0, 6) // moves while Rook is on the way
  await until(() => distance() < 2.5 && !rook.bot.pathfinder.goal, 'Rook arrives at the new place')
  teleport('Tester', 0, 20)
  await until(() => distance() > 8, 'player moved away')
  await sleep(2000)
  assert.ok(distance() > 8, 'Rook should not follow after "come"')
})

test('follows a moving player until told to stop', async () => {
  player.chat('follow me')
  await until(() => distance() < 4, 'Rook catches up')
  player.setControlState('forward', true)
  player.setControlState('sprint', true)
  let furthest = 0
  for (let i = 0; i < 50; i++) {
    await sleep(100)
    furthest = Math.max(furthest, distance())
  }
  player.clearControlStates()
  assert.ok(furthest < 10, `Rook fell ${furthest.toFixed(1)} blocks behind a sprinting player`)
  await until(() => distance() < 4, 'Rook keeps up')

  player.chat('stop')
  await until(() => heard.includes('Okay, staying here.'), 'stop reply')
  const { x, z } = player.entity.position
  teleport('Tester', Math.round(x) + 12, Math.round(z))
  await until(() => distance() > 8, 'player moved away')
  await sleep(2000)
  assert.ok(distance() > 8, 'Rook should stay after "stop"')
})

test('comes back after being disconnected', { timeout: 30_000 }, async () => {
  const back = once(rook, 'ready')
  server.send('kick Rook')
  await back
  assert.ok(rook.bot.entity)
})
