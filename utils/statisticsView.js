import { localDay, recentDays } from './statistics.js'
const scopes = '(本群|群|全部|全局|bot|机器人)'
const periods = '(今日|今天|本日|昨日|昨天|近7天|最近7天|本月|累计)'
export const statisticsRule = new RegExp(`^#(?:群指令统计|(?:bot|机器人)指令统计|指令统计)(?:\\s*${scopes})?(?:\\s*${periods})?$`, 'i')
export const STATISTICS_LIMIT = 10
export function parseStatisticsQuery(message, isGroup) {
  const match = String(message).match(statisticsRule)
  if (!match) return null
  const prefix = String(message).match(/^#(群|bot|机器人)?指令统计/i)?.[1]?.toLowerCase()
  const scope = prefix === '群' ? 'group' : prefix ? 'bot' : match[1] ? /^(本群|群)$/.test(match[1]) ? 'group' : 'bot' : isGroup ? 'group' : 'bot'
  const period = /^(今日|今天|本日)$/.test(match[2] || '') ? 'today' : /^(昨日|昨天)$/.test(match[2] || '') ? 'yesterday' : /7/.test(match[2] || '') ? 'week' : match[2] === '本月' ? 'month' : 'all'
  return { scope, period }
}
const format = value => Number(value).toLocaleString('zh-CN')
const periodNames = { all: '累计', today: '今日', yesterday: '昨日', week: '近7天', month: '本月' }
export function statisticsImageData(snapshot, { scope, period, bot, groupName = '', preview = false, now = Date.now() }) {
  const command = scope === 'group' ? '#群指令统计' : '#Bot指令统计'
  const periodName = periodNames[period]
  const today = localDay(now), days = recentDays(now), since = snapshot.startedAt ? localDay(Date.parse(snapshot.startedAt)) : ''
  const to = period === 'yesterday' ? days[5] : today
  const from = period === 'month' ? today.slice(0, 7) + '-01' : period === 'week' ? days[0] : period === 'all' ? since : to
  const dateText = day => day.replaceAll('-', '.')
  const rangeText = from ? from === to ? dateText(to) : `${dateText(from)} — ${dateText(to)}` : '从首次记录起累计'
  const total = snapshot.commands.reduce((sum, item) => sum + item.count, 0)
  const top = snapshot.commands[0]?.count || 1
  const pluginTop = snapshot.plugins[0]?.count || 1
  const trendTop = Math.max(1, ...snapshot.trend.map(item => item.count))
  const rows = snapshot.commands.slice(0, STATISTICS_LIMIT).map((item, index) => ({ ...item, rank: index + 1, value: format(item.count), width: Math.max(1, Math.round(item.count / top * 100)), percent: total ? (item.count / total * 100).toFixed(1) : '0.0' }))
  return {
    kind: 'statistics', title: `${periodName}${scope === 'group' ? '群' : 'Bot'}指令统计`, scope, periodName, rangeText,
    scopeText: scope === 'group' ? (groupName || '本群') : `Bot ${bot} · 全部群聊与私聊`, preview,
    metrics: [{ label: `${periodName}触发`, value: format(total), unit: '次' }, { label: '活跃指令', value: format(snapshot.commands.length), unit: '条' }, { label: '涉及插件', value: format(snapshot.plugins.length), unit: '个' }, { label: '首位指令占比', value: `${total ? ((snapshot.commands[0]?.count || 0) / total * 100).toFixed(1) : '0.0'}%`, unit: '' }],
    selectedTotal: format(total), commandCount: snapshot.commands.length, rows,
    plugins: snapshot.plugins.slice(0, 5).map((item, index) => ({ ...item, rank: index + 1, value: format(item.count), width: Math.max(1, Math.round(item.count / pluginTop * 100)) })),
    trend: snapshot.trend.map(item => ({ ...item, label: item.day.slice(5).replace('-', '/'), value: format(item.count), height: Math.max(2, Math.round(item.count / trendTop * 94)) })),
    switchCommand: `${command} ${period === 'all' ? '今日' : '累计'}`,
    since, trendTitle: period === 'week' ? '近七日趋势' : '近七日参考',
    notes: '同一条指令消息只记一次，别名合并统计；这里只统计触发次数。',
  }
}
export function statisticsText(data) {
  return [data.title, data.scopeText, data.rangeText, ...data.metrics.map(item => `${item.label}：${item.value}${item.unit ? ' ' + item.unit : ''}`),
    `${data.periodName}指令前十 · ${data.selectedTotal} 次`,
    ...data.rows.map(item => `${item.rank}. ${item.label}：${item.value} 次（${item.plugin}）`),
    !data.rows.length ? '当前范围暂无指令触发记录，启用后会自动累积。' : '',
    data.plugins.length ? `插件排行：\n${data.plugins.map(item => `${item.name}：${item.value} 次`).join('\n')}` : '',
    data.notes, data.since ? `从 ${data.since} 开始记录，近7天按服务器本地日期统计。` : '从首次有效触发开始记录，历史数据不补算。',
    `切换时间：${data.switchCommand}`,
  ].filter(Boolean).join('\n')
}
