import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { rcon } from './rcon.js'
import { ensureJar, EULA_URL, eulaAccepted, SERVER_ROOT, serverProperties } from './testserver.js'

// The server runs on the Windows desktop but listens only on the desktop's own 127.0.0.1. The laptop reaches it
// through SSH, so the offline-mode server is never open to any network and Windows needs no firewall rule.
const VERSION = '1.21.10'
const JAVA = 21
const PORT = 25565
const RCON_PORT = 25575
const JAVA_INFO = `https://api.adoptium.net/v3/assets/latest/${JAVA}/hotspot?os=windows&architecture=x64&image_type=jre`
const HEADER = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$root = "$env:USERPROFILE\\minecraft-companion"; $dir = "$root\\world-server"
function Running { Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like "*$root*" } }
`

export class Desktop {
  #host
  #tunnel = null

  constructor (host) { this.#host = host }

  #powershell (script) {
    const encoded = Buffer.from(HEADER + script, 'utf16le').toString('base64')
    const result = spawnSync('ssh', ['-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes', this.#host,
      `powershell -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand ${encoded}`], { encoding: 'utf8' })
    if (result.status === 255) throw new Error(`Can't reach the desktop: ${result.stderr.trim()}`)
    if (result.status !== 0) throw new Error(`On the desktop: ${(result.stderr || result.stdout).trim()}`)
    return result.stdout.trim()
  }

  running () { return this.#powershell('if (Running) { "yes" } else { "no" }') === 'yes' }

  /** First-time setup: Java, the server and optionally a world. Never touches a world that is already there. */
  async install ({ world = null, log = () => {} } = {}) {
    if (!eulaAccepted()) throw new Error(`Accept Minecraft's EULA first (${EULA_URL}): npm run server -- --accept-eula`)
    const state = JSON.parse(this.#powershell(`New-Item -ItemType Directory -Force $dir | Out-Null
@{ java = Test-Path "$root\\java\\bin\\java.exe"; jar = Test-Path "$dir\\server-${VERSION}.jar"; properties = Test-Path "$dir\\server.properties"; world = Test-Path "$dir\\world" } | ConvertTo-Json`))

    if (!state.java) {
      log(`Installing Java ${JAVA} (portable, only in this folder)...`)
      const response = await fetch(JAVA_INFO)
      const { link, checksum } = (await response.json())[0].binary.package
      this.#powershell(`$zip = "$root\\java.zip"
Invoke-WebRequest -UseBasicParsing '${link}' -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne '${checksum}') { Remove-Item $zip; throw 'Java download is damaged' }
Expand-Archive $zip "$root\\java-unpack" -Force
Move-Item (Get-ChildItem "$root\\java-unpack" -Directory | Select-Object -First 1).FullName "$root\\java"
Remove-Item "$root\\java-unpack", $zip -Recurse`)
    }
    if (!state.jar) {
      log('Copying the server...')
      this.#copy((await ensureJar(VERSION)).jar, `server-${VERSION}.jar`)
    }
    if (!state.properties) {
      const file = path.join(SERVER_ROOT, 'desktop.properties')
      fs.writeFileSync(file, serverProperties({ port: PORT }) +
        `enable-rcon=true\nrcon.port=${RCON_PORT}\nrcon.password=${randomBytes(18).toString('hex')}\n`, { mode: 0o600 })
      this.#copy(file, 'server.properties')
      fs.rmSync(file)
      this.#powershell('Set-Content -Encoding ascii "$dir\\eula.txt" "eula=true"')
    }
    if (world && !state.world) {
      log('Copying the world...')
      this.#copy(world, 'world')
    }
  }

  #copy (from, name) {
    const result = spawnSync('scp', ['-q', '-r', '-o', 'ConnectTimeout=10', from, `${this.#host}:minecraft-companion/world-server/${name}`], { encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`Copying to the desktop failed: ${result.stderr.trim()}`)
  }

  /** Starts the server detached from this connection, so it keeps running when the laptop goes away. */
  async start () {
    if (this.running()) return
    this.#powershell(`$command = '"' + "$root\\java\\bin\\java.exe" + '" -Xms1G -Xmx4G -jar "' + "$dir\\server-${VERSION}.jar" + '" nogui'
$result = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = $command; CurrentDirectory = $dir }
if ($result.ReturnValue -ne 0) { throw "Windows would not start it (code $($result.ReturnValue))" }`)
    for (let i = 0; i < 60; i++) {
      await sleep(2000)
      const state = this.#powershell(`if (-not (Running)) { 'stopped' } elseif (Get-NetTCPConnection -State Listen -LocalPort ${RCON_PORT} -ErrorAction SilentlyContinue) { 'ready' } else { 'starting' }`)
      if (state === 'ready') return
      if (state === 'stopped') throw new Error('The server stopped while starting. Its log is in minecraft-companion\\world-server\\logs on the desktop.')
    }
    throw new Error('The server is taking too long to start')
  }

  /** Opens the way to the desktop's server: it appears here as 127.0.0.1:25565. */
  async connect () {
    const forward = port => ['-L', `127.0.0.1:${port}:127.0.0.1:${port}`]
    const tunnel = spawn('ssh', ['-N', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ServerAliveInterval=10', ...forward(PORT), ...forward(RCON_PORT), this.#host], { stdio: ['ignore', 'ignore', 'pipe'] })
    let problem = ''
    tunnel.stderr.setEncoding('utf8').on('data', text => { problem += text })
    this.#tunnel = tunnel
    const password = this.#powershell('(Select-String -Path "$dir\\server.properties" -Pattern "^rcon.password=(.+)$").Matches[0].Groups[1].Value')
    for (let i = 0; i < 20; i++) {
      if (tunnel.exitCode !== null) throw new Error(`No connection to the desktop: ${problem.trim()}`)
      try {
        await rcon({ port: RCON_PORT, password, command: 'list' })
        this.command = command => rcon({ port: RCON_PORT, password, command })
        return tunnel
      } catch { await sleep(500) }
    }
    throw new Error("The desktop's server does not answer")
  }

  disconnect () { this.#tunnel?.kill() }

  /** Saves the world and stops the server. Needs connect() first. */
  async stop () {
    await this.command('stop')
    for (let i = 0; i < 30 && this.running(); i++) await sleep(1000)
    if (this.running()) throw new Error('The server is still running')
  }
}
