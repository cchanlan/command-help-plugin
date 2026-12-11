import { createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { commandNames } from './commands.js'
import { statisticsStore } from './statistics.js'

const stateKey = Symbol.for('command-help-plugin.statistics-tracker')
const state = globalThis[stateKey] ||= { tracked: new WeakSet(), pending: new WeakMap(), wrappers: new WeakMap(), proxies: new WeakMap(), originals: new Map(), sources: new Map(), context: new AsyncLocalStorage(), active: false, handled: 0, errors: 0, lastError: '' }
const identities = new Map()
const cleanLabel = value => String(value).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160)
const identity = (entry, rule) => {
  const source = rule.reg instanceof RegExp ? rule.reg.source : String(rule.reg || '')
  const flags = rule.reg instanceof RegExp ? rule.reg.flags : ''
  const cacheKey = JSON.stringify([entry.key, entry.name, source, flags, typeof rule.fnc === 'string' ? rule.fnc : 'function'])
  if (identities.has(cacheKey)) return identities.get(cacheKey)
  const commands = commandNames(source, flags).commands
  const plugin = String(entry.key || entry.name || '').replace(/\\/g, '/').split('/')[0].slice(0, 120)
  if (!plugin) return null
  const label = cleanLabel(commands[0] || `${entry.name || plugin}指令`)
  const key = createHash('sha256').update(JSON.stringify([plugin, String(entry.key), typeof rule.fnc === 'string' ? rule.fnc : [source, flags]])).digest('hex').slice(0, 24)
  const info = { key, label, plugin, commandOnly: !commands.length }
  if (identities.size >= 4096) identities.delete(identities.keys().next().value)
  identities.set(cacheKey, info)
  return info
}
const observe = async (event, info, time) => {
  if (!state.active || !event || typeof event !== 'object' || state.tracked.has(event)) return
  if (event.post_type && event.post_type !== 'message') return
  if (!event.self_id || !(event.message_type || event.isGroup || event.isPrivate)) return
  if (info.commandOnly && !/^[#＃*＊%％/!！][\s\S]*[\p{L}\p{N}]/u.test(String(event.msg || '').trim())) return
  if (state.pending.has(event)) { await state.pending.get(event).catch(() => {}); return }
  const promise = statisticsStore.record({ key: info.key, label: info.label, plugin: info.plugin, time, bot: String(event.self_id), group: event.group_id ? String(event.group_id) : '' })
  state.pending.set(event, promise)
  try { await promise; state.tracked.add(event); state.handled++ }
  catch (error) {
    state.errors++; state.lastError = error.userMessage || '统计保存失败，详细原因见日志'
    globalThis.logger?.warn?.(`[指令帮助] 本次触发未能保存统计: ${error.message}`)
  } finally { state.pending.delete(event) }
}
/** Proxy 保留原方法的 length 和 this，框架仍按原签名决定是否传入捕获组。 */
function wrap(fn, info) {
  if (typeof fn !== 'function' || !info) return fn
  const old = state.wrappers.get(fn)
  if (old) return old
  const wrapped = new Proxy(fn, {
    apply(target, receiver, args) {
      const event = args[0] && typeof args[0] === 'object' ? args[0] : receiver?.e
      const time = Date.now()
      if (state.context.getStore()?.event === event) return Reflect.apply(target, receiver, args)
      const result = state.context.run({ event }, () => Reflect.apply(target, receiver, args))
      if (result && typeof result.then === 'function') return Promise.resolve(result).then(async value => {
        if (value !== false) await observe(event, info, time)
        return value
      })
      // 同步处理函数仍保持同步返回；异步落盘由读取队列等待。
      if (result !== false) void observe(event, info, time)
      return result
    },
  })
  state.wrappers.set(fn, wrapped); state.wrappers.set(wrapped, wrapped)
  return wrapped
}
function instrument(instance, entry) {
  if (!instance || !Array.isArray(instance.rule)) return instance
  for (const rule of instance.rule) {
    try {
      if (!rule || rule.event && !String(rule.event).startsWith('message')) continue
      const info = identity(entry, rule)
      if (!info) continue
      if (typeof rule.fnc === 'function') {
        const original = rule.fnc, wrapped = wrap(original, info)
        if (wrapped !== original) {
          rule.fnc = wrapped
          if (instance === entry.plugin) state.sources.set(rule, { original, wrapped })
        }
      } else if (typeof rule.fnc === 'string' && typeof instance[rule.fnc] === 'function') {
        const original = instance[rule.fnc], wrapped = wrap(original, info)
        if (wrapped !== original) {
          const descriptor = Object.getOwnPropertyDescriptor(instance, rule.fnc)
          Object.defineProperty(instance, rule.fnc, { value: wrapped, writable: true, configurable: true, enumerable: descriptor?.enumerable ?? false })
          // 仅保留注册实例；逐消息新建的实例由 GC 回收。
          if (instance === entry.plugin) state.sources.set(instance, [...(state.sources.get(instance) || []), { name: rule.fnc, descriptor, wrapped }])
        }
      }
    } catch (error) { globalThis.logger?.debug?.(`[指令帮助] 跳过不可包装的处理入口 ${entry.key}: ${error.message}`) }
  }
  return instance
}
export function ensureStatisticsTracking(loader) {
  if (!Array.isArray(loader?.priority)) return
  state.active = true
  const current = new Set(loader.priority)
  for (const [entry, { original, proxy }] of state.originals) if (!current.has(entry)) {
    if (entry.class === proxy) entry.class = original
    state.originals.delete(entry)
    state.sources.delete(entry.plugin)
    for (const rule of entry.plugin?.rule || []) state.sources.delete(rule)
  }
  for (const entry of loader.priority) {
    if (!entry?.class || typeof entry.class !== 'function' || !String(entry.plugin?.event || 'message').startsWith('message')) continue
    if (state.proxies.has(entry.class)) continue
    const original = entry.class
    let proxy
    proxy = new Proxy(original, { construct(target, args, newTarget) { return instrument(Reflect.construct(target, args, newTarget === proxy ? target : newTarget), entry) } })
    try {
      entry.class = proxy
      state.proxies.set(proxy, original); state.originals.set(entry, { original, proxy })
      instrument(entry.plugin, entry)
    } catch (error) { globalThis.logger?.debug?.(`[指令帮助] 跳过不可包装的插件 ${entry.key}: ${error.message}`) }
  }
}
export function startStatisticsTracking(loader) {
  stopStatisticsTracking()
  ensureStatisticsTracking(loader)
  state.timer = setInterval(() => ensureStatisticsTracking(loader), 5000)
  state.timer.unref?.()
  globalThis.logger?.info?.(`[指令帮助] 指令统计已启动，接入 ${state.originals.size} 个消息处理模块`)
}
export function stopStatisticsTracking() {
  state.active = false
  clearInterval(state.timer)
  for (const [entry, { original, proxy }] of state.originals) if (entry.class === proxy) entry.class = original
  for (const [target, source] of state.sources) {
    if (Array.isArray(source)) for (const item of source) {
      if (target[item.name] !== item.wrapped) continue
      if (item.descriptor) Object.defineProperty(target, item.name, item.descriptor)
      else delete target[item.name]
    }
    else if (target.fnc === source.wrapped) target.fnc = source.original
  }
  state.originals.clear(); state.sources.clear()
  state.wrappers = new WeakMap(); state.proxies = new WeakMap()
}
export const statisticsTrackingStatus = () => ({ active: state.active, wrapped: state.originals.size, handled: state.handled, errors: state.errors, lastError: state.lastError })
