import fs from 'node:fs'

export const DEFAULTS = {
  name: 'Rook',
  host: '127.0.0.1',
  port: 25565,
  // The bot refuses to connect anywhere that isn't listed here. Own worlds only.
  allowedHosts: ['127.0.0.1', 'localhost'],
  // Player names the bot listens to. Empty = everyone on the server.
  owners: [],
  // Runs on the Claude Code login (claude -p)
  model: 'claude-haiku-5-5',
  // SSH name of the Windows computer that runs the server (npm run desktop)
  desktop: 'desktop'
}

/** Defaults overridden by config.local.json (not in git), then by command line values. */
export function loadConfig (file, overrides = {}) {
  const local = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const config = { ...DEFAULTS, ...local, ...overrides }
  if (!/^\w{3,16}$/.test(config.name)) {
    throw new Error(`"${config.name}" is not a valid player name (3-16 letters, digits or _)`)
  }
  return config
}

export function assertAllowed ({ host, allowedHosts }) {
  const wanted = String(host).toLowerCase()
  if (!allowedHosts.some(h => h.toLowerCase() === wanted)) {
    throw new Error(`${host} is not in allowedHosts. Rook only joins your own worlds; add the address to config.local.json if it is one.`)
  }
}
