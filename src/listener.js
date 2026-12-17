const HISTORY = 10
const WAITING = 2

/** Should Claude hear this? Always when named; otherwise only when there is nobody else it could be meant for. */
export const isForUs = (message, name, otherPlayers) =>
  otherPlayers <= 1 || new RegExp(`\\b${name}\\b`, 'i').test(message)

/**
 * Passes chat to Claude one message at a time and carries out the answer.
 * think({ from, message, history }) returns a checked decision; act(from, decision) does it.
 */
export class Listener {
  #think
  #act
  #onError
  #history = []
  #queue = []
  #busy = false
  #orders = 0

  constructor ({ think, act, onError }) {
    this.#think = think
    this.#act = act
    this.#onError = onError
  }

  remember (who, text) {
    this.#history.push(`${who}: ${text}`)
    if (this.#history.length > HISTORY) this.#history.shift()
  }

  /** A direct command was carried out: whatever Claude is still thinking about is out of date. */
  overrule () {
    this.#orders++
    this.#queue = []
  }

  async hear (from, message) {
    this.#queue.push({ from, message })
    if (this.#queue.length > WAITING) this.#queue.shift()
    if (this.#busy) return
    this.#busy = true
    while (this.#queue.length) {
      const next = this.#queue.shift()
      const history = [...this.#history]
      this.remember(next.from, next.message)
      const order = this.#orders
      try {
        const decision = await this.#think({ ...next, history })
        if (order === this.#orders) this.#act(next.from, decision)
      } catch (error) {
        this.#onError(error)
      }
    }
    this.#busy = false
  }
}
