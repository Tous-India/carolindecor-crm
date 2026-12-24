/**
 * Query fragments for the spam flag.
 *
 * `$ne: true`, never `false`: leads saved before the flag existed have no
 * field at all, and `{ isSpam: false }` would silently drop every one of them.
 */
export const NOT_SPAM = { isSpam: { $ne: true } } as const;
export const ONLY_SPAM = { isSpam: true } as const;
