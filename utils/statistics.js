import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { validIdentity as identifier } from './identity.js'

const defaultFile = fileURLToPath(new URL('../../../data/command-help-plugin/statistics.json', import.meta.url))
const stores = globalThis[Symbol.for('command-help-plugin.statistics-stores')] ||= new Map()
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const natural = value => Number.isSafeInteger(value) && value >= 0
const blankBucket = () => ({ total: 0, commands: {}, days: {} })
const businessError = () => Object.assign(new Error('指令统计暂时无法读写，已保留原数据，请联系主人检查。'), { userMessage: '指令统计暂时无法读写，已保留原数据，请联系主人检查。' })
export function localDay(time = Date.now()) {
  const date = new Date(time)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function recentDays(time = Date.now(), length = 7) {
  const date = new Date(time)
  date.setHours(12, 0, 0, 0)
  return Array.from({ length }, (_, index) => {
    const day = new Date(date); day.setDate(day.getDate() - length + 1 + index)
    return localDay(day)
  })
}
const validCountMap = value => object(value) && Object.entries(value).every(([key, count]) => /^[a-f0-9]{24}$/.test(key) && natural(count))
const validBucket = bucket => object(bucket) && natural(bucket.total) && object(bucket.commands) && Object.entries(bucket.commands).every(([key, item]) => /^[a-f0-9]{24}$/.test(key) && object(item) && typeof item.label === 'string' && item.label.length <= 160 && typeof item.plugin === 'string' && item.plugin.length <= 120 && natural(item.count)) && object(bucket.days) && Object.entries(bucket.days).every(([day, item]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && object(item) && natural(item.total) && validCountMap(item.commands))
const validData = data => data?.version === 1 && natural(data.seq) && object(data.bots) && Object.entries(data.bots).every(([id, bot]) => identifier(id) && typeof bot.startedAt === 'string' && Number.isFinite(Date.parse(bot.startedAt)) && validBucket(bot.all) && object(bot.groups) && Object.entries(bot.groups).every(([group, bucket]) => identifier(group) && validBucket(bucket)))
const validEntry = entry => object(entry) && natural(entry.seq) && entry.seq > 0 && natural(entry.time) && identifier(entry.bot) && (entry.group === '' || identifier(entry.group)) && /^[a-f0-9]{24}$/.test(entry.key) && typeof entry.label === 'string' && entry.label.length > 0 && entry.label.length <= 160 && typeof entry.plugin === 'string' && entry.plugin.length > 0 && entry.plugin.length <= 120

/** 每次触发先追加日志，再更新内存；快照和日志使用序号去重，重启不丢已确认的计数。 */
export function createStatisticsStore({ file = defaultFile, compactEvery = 200 } = {}) {
  file = path.resolve(file)
  if (stores.has(file)) return stores.get(file)
  const journal = `${file}.journal.jsonl`
  let data, loading, writeFailure, tail = Promise.resolve(), journalEntries = 0
  const apply = entry => {
    if (entry.seq <= data.seq) return
    if (entry.seq !== data.seq + 1) throw new Error('statistics sequence gap')
    const bot = data.bots[entry.bot] ||= { startedAt: new Date(entry.time).toISOString(), all: blankBucket(), groups: {} }
    const day = localDay(entry.time), cutoff = recentDays(entry.time, 31)[0]
    for (const bucket of [bot.all, ...(entry.group ? [bot.groups[entry.group] ||= blankBucket()] : [])]) {
      bucket.total++
      const item = bucket.commands[entry.key] ||= { label: entry.label, plugin: entry.plugin, count: 0 }
      item.count++; item.label = entry.label; item.plugin = entry.plugin
      const daily = bucket.days[day] ||= { total: 0, commands: {} }
      daily.total++; daily.commands[entry.key] = (daily.commands[entry.key] || 0) + 1
      for (const key of Object.keys(bucket.days)) if (key < cutoff) delete bucket.days[key]
    }
    data.seq = entry.seq
  }
  const load = () => loading ||= (async () => {
    try {
      try {
        if ((await fs.stat(file)).size > 64 * 1024 * 1024) throw new Error('statistics snapshot too large')
        data = JSON.parse(await fs.readFile(file, 'utf8'))
        if (!validData(data)) throw new Error('invalid statistics snapshot')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        data = { version: 1, seq: 0, bots: {} }
      }
      try {
        if ((await fs.stat(journal)).size > 16 * 1024 * 1024) throw new Error('statistics journal too large')
        const body = await fs.readFile(journal, 'utf8')
        if (body && !body.endsWith('\n')) throw new Error('incomplete statistics journal')
        for (const line of body.split('\n').filter(Boolean)) {
          const entry = JSON.parse(line)
          if (!validEntry(entry)) throw new Error('invalid statistics journal')
          apply(entry); journalEntries++
        }
      } catch (error) { if (error.code !== 'ENOENT') throw error }
    } catch (error) {
      globalThis.logger?.error?.(`[指令帮助] 统计读取失败: ${error.stack || error}`)
      throw businessError()
    }
  })()
  const run = operation => {
    const task = tail.catch(() => {}).then(async () => { await load(); if (writeFailure) throw businessError(); return operation() })
    tail = task.catch(() => {})
    return task
  }
  const compact = async () => {
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      const body = JSON.stringify(data)
      if (Buffer.byteLength(body) > 64 * 1024 * 1024) throw new Error('statistics snapshot too large')
      await fs.writeFile(temp, body, { mode: 0o600, flag: 'wx' })
      await fs.rename(temp, file)
      await fs.writeFile(journal, '', { mode: 0o600 })
      journalEntries = 0
    } finally { await fs.unlink(temp).catch(() => {}) }
  }
  const store = {
    record: event => run(async () => {
      const entry = { ...event, seq: data.seq + 1 }
      if (!validEntry(entry)) throw new Error('invalid statistics event')
      try {
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.appendFile(journal, JSON.stringify(entry) + '\n', { mode: 0o600 })
        apply(entry); journalEntries++
      } catch (error) {
        writeFailure = error
        globalThis.logger?.error?.(`[指令帮助] 统计保存失败: ${error.stack || error}`)
        throw businessError()
      }
      if (journalEntries >= compactEvery) {
        try { await compact() }
        catch (error) { globalThis.logger?.error?.(`[指令帮助] 统计快照暂未完成，触发日志已保留: ${error.stack || error}`) }
      }
    }),
    snapshot: ({ bot, group = '', period = 'all', now = Date.now() }) => run(() => {
      const owner = data.bots[String(bot)], bucket = group ? owner?.groups[String(group)] : owner?.all
      const days = recentDays(now), today = days[6], yesterday = days[5]
      const selected = period === 'today' ? [today] : period === 'yesterday' ? [yesterday] : period === 'month' ? Object.keys(bucket?.days || {}).filter(day => day.startsWith(today.slice(0, 7) + '-') && day <= today) : days
      const counts = {}
      if (period === 'all') for (const [key, item] of Object.entries(bucket?.commands || {})) counts[key] = item.count
      else for (const day of selected) for (const [key, count] of Object.entries(bucket?.days[day]?.commands || {})) counts[key] = (counts[key] || 0) + count
      const commands = Object.entries(counts).filter(([, count]) => count > 0).map(([key, count]) => ({ ...bucket.commands[key], key, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN') || a.key.localeCompare(b.key))
      const plugins = new Map()
      for (const item of commands) plugins.set(item.plugin, (plugins.get(item.plugin) || 0) + item.count)
      return {
        startedAt: owner?.startedAt || '', total: bucket?.total || 0,
        today: bucket?.days[today]?.total || 0, yesterday: bucket?.days[yesterday]?.total || 0,
        week: days.reduce((sum, day) => sum + (bucket?.days[day]?.total || 0), 0),
        commands, plugins: [...plugins].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        trend: days.map(day => ({ day, count: bucket?.days[day]?.total || 0 })),
      }
    }),
    flush: () => run(async () => { if (journalEntries) await compact() }),
  }
  stores.set(file, store)
  return store
}
export const statisticsStore = createStatisticsStore()
