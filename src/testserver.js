import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
export const EULA_URL = 'https://aka.ms/MinecraftEULA'
export const SERVER_ROOT = path.join(import.meta.dirname, '..', 'server')

async function fetchJson (url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.json()
}

/** Downloads Mojang's official server jar once. Returns { jar, java } where java is the major version it needs. */
export async function ensureJar (version, root = SERVER_ROOT) {
  const jars = path.join(root, 'jars')
  const jar = path.join(jars, `${version}.jar`)
  const infoFile = path.join(jars, `${version}.json`)
  if (fs.existsSync(jar) && fs.existsSync(infoFile)) return { jar, ...JSON.parse(fs.readFileSync(infoFile, 'utf8')) }

  const manifest = await fetchJson(MANIFEST)
  const entry = manifest.versions.find(v => v.id === version)
  if (!entry) throw new Error(`Minecraft ${version} doesn't exist`)
  const details = await fetchJson(entry.url)
  const download = details.downloads.server
  if (!download) throw new Error(`Minecraft ${version} has no server download`)
  const response = await fetch(download.url)
  if (!response.ok) throw new Error(`${download.url}: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (createHash('sha1').update(data).digest('hex') !== download.sha1) throw new Error('Server download is damaged, try again')

  const info = { java: details.javaVersion?.majorVersion ?? 8 }
  fs.mkdirSync(jars, { recursive: true })
  fs.writeFileSync(jar, data)
  fs.writeFileSync(infoFile, JSON.stringify(info))
  return { jar, ...info }
}

/** Versions made for Java 8 often break on newer ones; from Java 16 on, newer is fine. Prefers the closest match. */
export function pickJava (needed, installed) {
  const usable = installed.filter(j => needed < 16 ? j.major === needed : j.major >= needed)
  return usable.sort((a, b) => a.major - b.major)[0] ?? null
}

/** Java from the system and the ones the Minecraft launcher downloaded. */
export function installedJavas () {
  const inside = (dir, rest) => fs.existsSync(dir) ? fs.readdirSync(dir).map(name => path.join(dir, ...rest(name))) : []
  const candidates = [
    'java',
    ...inside('/usr/lib/jvm', name => [name, 'bin', 'java']),
    ...inside(path.join(os.homedir(), '.minecraft', 'runtime'), name => [name, 'linux', name, 'bin', 'java'])
  ]
  return candidates.flatMap(command => {
    // Java prints its version to stderr: 'openjdk version "21.0.7"', or "1.8.0_402" for Java 8
    const out = spawnSync(command, ['-version'], { encoding: 'utf8' }).stderr ?? ''
    const match = out.match(/version "(?:1\.)?(\d+)/)
    return match ? [{ command, major: Number(match[1]) }] : []
  })
}

export function serverProperties ({ port, flat = false, peaceful = false }) {
  return Object.entries({
    // Offline mode doesn't check accounts, so the server must stay on this computer.
    'server-ip': '127.0.0.1',
    'server-port': port,
    'online-mode': false,
    'enforce-secure-profile': false,
    'white-list': false,
    'spawn-protection': 0,
    'allow-flight': true,
    'view-distance': 8,
    difficulty: peaceful ? 'peaceful' : 'normal',
    'spawn-monsters': !peaceful,
    motd: 'Rook test world',
    ...(flat && { 'level-type': 'flat' })
  }).map(([key, value]) => `${key}=${value}`).join('\n') + '\n'
}

export const eulaAccepted = (root = SERVER_ROOT) => fs.existsSync(path.join(root, 'eula-accepted'))

export function acceptEula (root = SERVER_ROOT) {
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, 'eula-accepted'), `${EULA_URL} accepted ${new Date().toISOString()}\n`)
}

/**
 * Starts a local server and waits until it is ready.
 * Returns { port, send(command), stop() } and emits 'line' and 'exit'.
 */
export async function startServer ({ version, port = 25565, world = version, flat, peaceful, fresh = false, root = SERVER_ROOT }) {
  if (!eulaAccepted(root)) throw new Error(`Accept Minecraft's EULA first (${EULA_URL}): npm run server -- --accept-eula`)
  const { jar, java: needed } = await ensureJar(version, root)
  const java = pickJava(needed, installedJavas())
  if (!java) throw new Error(`Minecraft ${version} needs Java ${needed}, which isn't installed`)

  const dir = path.join(root, 'worlds', world)
  if (fresh) fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  const properties = path.join(dir, 'server.properties')
  if (!fs.existsSync(properties)) fs.writeFileSync(properties, serverProperties({ port, flat, peaceful }))

  const child = spawn(java.command, ['-Xmx2G', '-jar', jar, 'nogui'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] })
  const server = new EventEmitter()
  server.port = port
  server.send = command => child.stdin.write(command + '\n')
  server.stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const exited = once(child, 'exit')
    server.send('stop')
    const kill = setTimeout(() => child.kill('SIGKILL'), 20_000)
    await exited
    clearTimeout(kill)
  }

  const recent = []
  await new Promise((resolve, reject) => {
    let rest = ''
    const read = chunk => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()
      for (const line of lines) {
        recent.push(line)
        if (recent.length > 15) recent.shift()
        server.emit('line', line)
        if (/Done \([\d.,]+s\)!/.test(line)) resolve()
      }
    }
    child.stdout.setEncoding('utf8').on('data', read)
    child.stderr.setEncoding('utf8').on('data', read)
    child.once('error', reject)
    child.once('exit', code => {
      reject(new Error(`The server stopped while starting (code ${code}):\n${recent.join('\n')}`))
      server.emit('exit', code)
    })
  })
  return server
}
