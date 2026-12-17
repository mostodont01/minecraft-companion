/** Seconds to wait before reconnect attempt n (0, 1, 2...): 2, 4, 8, then 10. */
export const retryDelay = attempt => Math.min(2 ** (attempt + 1), 10)

/** Retrying can't fix a version that isn't supported. */
export const isPermanent = message => /unsupported|not supported|no data available/i.test(message)
