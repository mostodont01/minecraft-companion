#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { acceptEula, startServer } from '../src/testserver.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: '25565' },
    fresh: { type: 'boolean', default: false },
    'accept-eula': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  }
})
if (values.help) {
  console.log(`npm run server -- [version] [--fresh] [--port 25565] [--accept-eula]

Starts a test world (default 1.21.10) that only this computer can reach.
--fresh deletes that version's test world and makes a new one.
Type server commands here, e.g. "op YourName" or "stop".`)
  process.exit()
}
if (values['accept-eula']) acceptEula()

const version = positionals[0] ?? '1.21.10'
console.log(`Starting Minecraft ${version} on 127.0.0.1:${values.port}...`)
try {
  const server = await startServer({ version, port: Number(values.port), fresh: values.fresh })
  console.log(`Ready. In the game: Multiplayer > Direct Connection > 127.0.0.1:${values.port}\nType "stop" to end it.`)
  server.on('line', line => console.log(line))
  server.on('exit', code => process.exit(code ?? 0))
  process.stdin.on('data', text => server.send(text.toString().trimEnd()))
  process.on('SIGINT', () => server.stop())
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
