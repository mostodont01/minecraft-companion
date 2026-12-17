import net from 'node:net'

const LOGIN = 3
const COMMAND = 2

export function encodePacket (id, type, text) {
  const body = Buffer.from(text, 'utf8')
  const packet = Buffer.alloc(14 + body.length)
  packet.writeInt32LE(10 + body.length, 0)
  packet.writeInt32LE(id, 4)
  packet.writeInt32LE(type, 8)
  body.copy(packet, 12)
  return packet
}

/** Takes complete packets off the front of a buffer: { packets: [{ id, text }], rest }. */
export function decodePackets (buffer) {
  const packets = []
  while (buffer.length >= 4 && buffer.length >= 4 + buffer.readInt32LE(0)) {
    const end = 4 + buffer.readInt32LE(0)
    packets.push({ id: buffer.readInt32LE(4), text: buffer.toString('utf8', 12, end - 2) })
    buffer = buffer.subarray(end)
  }
  return { packets, rest: buffer }
}

/** Runs one server command over RCON and returns its answer. */
export function rcon ({ port, password, command, timeout = 10_000 }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(encodePacket(1, LOGIN, password)))
    let rest = Buffer.alloc(0)
    const finish = (settle, value) => { socket.destroy(); settle(value) }
    socket.setTimeout(timeout, () => finish(reject, new Error('The server did not answer')))
    socket.on('error', error => finish(reject, error))
    socket.on('close', () => reject(new Error('The server closed the connection')))
    socket.on('data', data => {
      const decoded = decodePackets(Buffer.concat([rest, data]))
      rest = decoded.rest
      for (const { id, text } of decoded.packets) {
        if (id === -1) return finish(reject, new Error('Wrong RCON password'))
        if (id === 1) socket.write(encodePacket(2, COMMAND, command))
        if (id === 2) return finish(resolve, text)
      }
    })
  })
}
