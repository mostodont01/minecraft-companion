const COMMANDS = [
  ['follow', /^(follow( me)?|come with me)$/],
  ['come', /^(come|come here|come to me)$/],
  ['stop', /^(stop|stay|wait|stop following( me)?)$/]
]

/** Turns a chat message into 'follow' | 'come' | 'stop', or null. The bot's name in front is optional. */
export function parseCommand (message, botName) {
  let text = message.toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  const name = botName.toLowerCase()
  text = text.replace(new RegExp(`^(hey )?${name} `), '').replace(new RegExp(` ${name}$`), '')
  text = text.replace(/^please /, '').replace(/ please$/, '')
  return COMMANDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}
