import assert from 'node:assert/strict'
import net from 'node:net'
import { test } from 'node:test'
import { decodePackets, encodePacket, rcon } from '../src/rcon.js'

test('packets survive being cut in pieces', () => {
  const data = Buffer.concat([encodePacket(1, 2, 'ahoj světe'), encodePacket(2, 0, '')])
  const { packets, rest } = decodePackets(data.subarray(0, data.length - 3))
  assert.deepEqual(packets, [{ id: 1, text: 'ahoj světe' }])
  assert.deepEqual(decodePackets(Buffer.concat([rest, data.subarray(data.length - 3)])).packets, [{ id: 2, text: '' }])
})

test('logs in, runs a command, and reports a wrong password', async t => {
  const server = net.createServer(socket => socket.on('data', data => {
    const { packets: [{ id, text }] } = decodePackets(data)
    if (id === 1) socket.write(encodePacket(text === 'secret' ? 1 : -1, 2, ''))
    else socket.write(encodePacket(id, 0, `ran ${text}`))
  }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { port } = server.address()
  assert.equal(await rcon({ port, password: 'secret', command: 'list' }), 'ran list')
  await assert.rejects(rcon({ port, password: 'nope', command: 'list' }), /password/)
})
