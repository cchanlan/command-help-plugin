/** 适配器标识按不透明字符串保留，兼容 QQBot 的 : 和 Windows 私用区分隔符。 */
export const validIdentity = value => typeof value === 'string' && /^[\w.:\-\uF03A]{1,200}$/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value)
const classic = value => /^[\w.-]{1,64}$/.test(value)
export function favoriteOwner(bot, user) {
  bot = String(bot ?? ''); user = String(user ?? '')
  if (!validIdentity(bot) || !validIdentity(user)) return ''
  // 旧QQ账号继续使用原键；带命名空间的标识使用元组，避免冒号拼接碰撞。
  return classic(bot) && classic(user) ? `${bot}:${user}` : JSON.stringify([bot, user])
}
export function validFavoriteOwner(owner) {
  if (typeof owner !== 'string' || owner.length > 1024) return false
  if (/^[\w.-]{1,64}:[\w.-]{1,64}$/.test(owner)) return true
  try {
    const tuple = JSON.parse(owner)
    return Array.isArray(tuple) && tuple.length === 2 && tuple.every(validIdentity) && favoriteOwner(...tuple) === owner
  } catch { return false }
}
