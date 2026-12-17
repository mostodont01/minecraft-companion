import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { parseCommand } from '../src/commands.js'
import { Companion } from '../src/companion.js'
import { assertAllowed, DEFAULTS, loadConfig } from '../src/config.js'
import { isPermanent, retryDelay } from '../src/reconnect.js'
import { pickJava, serverProperties, startServer } from '../src/testserver.js'

test('commands with and without the name', () => {
  for (const text of ['follow me', 'Rook, follow me!', 'hey rook follow me please', 'follow me rook']) {
    assert.equal(parseCommand(text, 'Rook'), 'follow', text)
  }
  assert.equal(parseCommand('come here', 'Rook'), 'come')
  assert.equal(parseCommand('come with me', 'Rook'), 'follow')
  assert.equal(parseCommand('ROOK STOP', 'Rook'), 'stop')
})

test('ordinary chat is not a command', () => {
  for (const text of ['', 'rook', "don't stop", 'did you follow me yesterday', 'come on', 'rookie stop']) {
    assert.equal(parseCommand(text, 'Rook'), null, text)
  }
})

test('only listed addresses are allowed', () => {
  assertAllowed({ ...DEFAULTS, host: 'LOCALHOST' })
  for (const host of ['mc.hypixel.net', '127.0.0.1.evil.com', '']) {
    assert.throws(() => assertAllowed({ ...DEFAULTS, host }), /allowedHosts/)
    assert.throws(() => new Companion({ ...DEFAULTS, host }), /allowedHosts/)
  }
})

test('local config overrides defaults, command line overrides both', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  const file = path.join(dir, 'config.json')
  assert.deepEqual(loadConfig(file), DEFAULTS)
  fs.writeFileSync(file, '{"port": 1, "owners": ["Me"]}')
  assert.deepEqual(loadConfig(file, { port: 2 }), { ...DEFAULTS, port: 2, owners: ['Me'] })
  assert.throws(() => loadConfig(file, { name: 'a b' }), /valid player name/)
})

test('reconnect waits longer each time, up to 10 s', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 20].map(retryDelay), [2, 4, 8, 10, 10, 10])
  assert.ok(isPermanent('unsupported protocol version: 999'))
  assert.ok(!isPermanent('connect ECONNREFUSED 127.0.0.1:25565'))
})

test('can be told to leave while the server is down', { timeout: 10_000 }, async () => {
  const rook = new Companion({ ...DEFAULTS, port: 1 })
  const log = []
  await new Promise(resolve => {
    rook.on('log', text => {
      log.push(text)
      if (text.startsWith('Disconnected')) resolve()
    })
    rook.start()
  })
  rook.leave()
  await new Promise(resolve => setTimeout(resolve, 2500))
  assert.equal(log.filter(text => text.startsWith('Joining')).length, 1, 'no rejoin after leaving')
})

test('picks a Java that can run the server', () => {
  const installed = [{ major: 25 }, { major: 21 }]
  assert.equal(pickJava(17, installed).major, 21)
  assert.equal(pickJava(25, installed).major, 25)
  assert.equal(pickJava(8, installed), null)
})

test('the offline-mode server is only reachable from this computer', () => {
  const properties = serverProperties({ port: 1234 })
  assert.match(properties, /^online-mode=false$/m)
  assert.match(properties, /^server-ip=127\.0\.0\.1$/m)
})

test('the server does not start before the EULA is accepted', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rook-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  await assert.rejects(startServer({ version: '1.21.10', root }), /EULA/)
})
