#!/usr/bin/env node
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Companion } from '../src/companion.js'
import { loadConfig } from '../src/config.js'

try {
  const { values } = parseArgs({ options: { host: { type: 'string' }, port: { type: 'string' } } })
  const overrides = { ...(values.host && { host: values.host }), ...(values.port && { port: Number(values.port) }) }
  const companion = new Companion(loadConfig(path.join(import.meta.dirname, '..', 'config.local.json'), overrides))
  companion.on('log', text => console.log(text))
  companion.on('gaveUp', () => process.exit(1))
  process.on('SIGINT', () => {
    companion.leave()
    setTimeout(() => process.exit(), 500)
  })
  companion.start()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
