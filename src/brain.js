import { spawn } from 'node:child_process'
import os from 'node:os'
import { sourcesOf } from './gather.js'

export const ACTIONS = ['none', 'follow', 'come', 'stop', 'fetch', 'give']

const SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string', description: 'Your chat reply. One short sentence.' },
    action: { type: 'string', enum: ACTIONS },
    item: { type: 'string', description: 'For fetch and give: exact Minecraft item id without "minecraft:", e.g. oak_log' },
    count: { type: 'integer', description: 'For fetch and give' }
  },
  required: ['say', 'action']
}

export const systemPrompt = name => `You are ${name}, a companion who plays Minecraft in the same world as your friend. You read their chat message and choose ONE action.

Actions:
- follow: keep walking with them. come: walk to them once. stop: stop what you are doing and stay.
- fetch: get an item by digging blocks nearby and bring it to them. Works for logs, dirt, sand, cobblestone, ores and so on.
- give: hand over something from your inventory.
- none: just talk, or keep doing what you are doing.

You can't craft, build, hunt, farm, smelt or open chests yet. If asked, say so and choose none. Eating, fighting back and running from monsters happen by themselves.

Rules:
- Item ids must exist in Minecraft, with the drop as the item: "stone" is cobblestone, "iron" is raw_iron. "wood" means logs: choose the kind listed under "nearby".
- If they don't say how many: 8 for common things, 1 for tools. At most 64.
- Promise only what the chosen action does. If you don't understand, ask, with none.
- Chatting about something is not an order. Only change what you are doing when they want that.
- Talk like a friend in game chat: short, relaxed, a bit dry. No emoji, no markdown. Answer in the language they write in.`

export function buildPrompt ({ from, message, situation, history }) {
  const chat = history.length ? `Chat so far:\n${history.join('\n')}\n\n` : ''
  return `Your situation:\n${JSON.stringify(situation)}\n\n${chat}New message from ${from}: ${message}`
}

/** Chat text that is safe to send: one line, no commands, no characters the server kicks for. */
export function cleanSay (text) {
  return String(text ?? '').replace(/[\p{Cc}\u00a7]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[/\s]+/, '').slice(0, 240)
}

/** Digging stone gives cobblestone, iron_ore gives raw_iron: turns a block name into the item it drops. */
function dropOf (name, registry) {
  if (sourcesOf(registry, registry.itemsByName[name]).length) return name
  const drop = registry.blocksByName[name]?.drops?.[0]
  return registry.items[drop]?.name ?? name
}

/** Never trusts the model: unknown actions and items become a plain reply. */
export function checkDecision (raw, registry) {
  const say = cleanSay(raw?.say)
  const action = ACTIONS.includes(raw?.action) ? raw.action : 'none'
  if (action !== 'fetch' && action !== 'give') return { say, action }
  const item = String(raw.item ?? '').toLowerCase().replace(/^minecraft:/, '').trim().replace(/ /g, '_')
  if (!Object.hasOwn(registry.itemsByName, item)) return { say: "I'm not sure which item you mean.", action: 'none' }
  const count = Math.min(Math.max(Math.trunc(Number(raw.count)) || 1, 1), 64)
  return { say, action, item: action === 'fetch' ? dropOf(item, registry) : item, count }
}

/** Asks Claude through the Claude Code login. No tools, no settings, no saved session: text in, one decision out. */
export function askClaude ({ name, model, prompt, timeout = 30_000 }) {
  const args = [
    '-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
    '--system-prompt', systemPrompt(name), '--json-schema', JSON.stringify(SCHEMA), '--output-format', 'json'
  ]
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8').on('data', data => { out += data })
    child.stderr.setEncoding('utf8').on('data', data => { err += data })
    child.stdin.on('error', () => {})
    child.on('error', reject)
    child.on('close', code => {
      try {
        const result = JSON.parse(out)
        if (result.is_error || !result.structured_output) throw new Error(result.result || 'no decision')
        resolve(result.structured_output)
      } catch (error) {
        reject(new Error(`Claude failed (code ${code}): ${(err || error.message).trim().slice(0, 300)}`))
      }
    })
    child.stdin.end(prompt)
  })
}
