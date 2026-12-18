import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadHostDeps } from './lib/hostdeps.mjs'
import { homeDir } from './lib/paths.mjs'

const hostDeps = await loadHostDeps()
const z = hostDeps.z
const defineTool = hostDeps.defineTool

export const name = 'douyin-dm-reader'
export const inject = ['tools']

export const Config = !z ? undefined : z.object({
  enabled: z.boolean().default(true).extra('volatile', true),
  defaultPeer: z.string().default('').extra('volatile', true),
  defaultPeerId: z.string().default('').extra('volatile', true),
  readLimit: z.natural().default(30).extra('volatile', true),
})

const textOutput = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
}

const safeJson = (value) => {
  try { return JSON.parse(JSON.stringify(value)) } catch { return String(value) }
}

function runScript(pluginDir, stateDir, args, timeout = 180000) {
  return new Promise((resolve) => {
    const file = join(pluginDir, 'tools', 'dm-read.mjs')
    if (!existsSync(file)) return resolve({ status: -1, stdout: '', stderr: '缺少 tools/dm-read.mjs' })
    const child = spawn(process.execPath, [file, ...args], {
      env: { ...process.env, DOUYIN_DM_HOME: stateDir, DOUYIN_HOME: stateDir },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let done = false
    const finish = (status) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ status: status ?? -1, stdout, stderr })
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, 5000).unref?.()
    }, timeout)
    timer.unref?.()
    child.stdout.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', (error) => { stderr += String(error?.message || error); finish(-1) })
    child.on('close', finish)
  })
}

function parseResult(run) {
  const text = String(run.stdout || '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)) } catch { /* fall through */ }
  }
  return { ok: false, error: String(run.stderr || run.stdout || '读取脚本没有返回结果').trim() }
}

export function apply(ctx, inputConfig = {}) {
  const pluginDir = dirname(fileURLToPath(import.meta.url))
  let stateDir = ''
  try {
    const pathGetter = ctx?.get?.('dshHomePath')
    if (typeof pathGetter === 'function') stateDir = String(pathGetter('douyin-dm-reader') || '')
    else if (typeof pathGetter === 'string' && pathGetter) stateDir = join(pathGetter, 'douyin-dm-reader')
  } catch {}
  if (!stateDir) { process.env.DOUYIN_DM_HOME = process.env.DOUYIN_DM_HOME || '' ; stateDir = homeDir() }
  process.env.DOUYIN_DM_HOME = stateDir
  const defaults = { enabled: true, defaultPeer: '', defaultPeerId: '', readLimit: 30 }
  const cfg = { ...defaults }
  for (const key of Object.keys(defaults)) {
    const value = inputConfig?.[key]
    if (typeof value === typeof defaults[key]) cfg[key] = value
  }
  for (const note of hostDeps.notes) ctx.logger?.info?.('[douyin-dm-reader] ' + note)

  const tool = (spec) => ctx.tools.register(defineTool({
    ...spec,
    output: textOutput,
    async execute(args, exec) { return safeJson(await spec.execute(args, exec)) },
  }))

  tool({
    name: 'douyin_dm_list',
    description: '列出当前已登录抖音账号能看到的私信会话。只读，不发送消息。',
    parameters: {
      limit: { type: 'number', description: '最多返回多少个会话，默认 100' },
    },
    async execute(args) {
      if (cfg.enabled === false) return { ok: false, error: '插件已关闭，请在 DSH 插件设置里打开 enabled' }
      const limit = Math.max(1, Math.min(Number(args?.limit || 100), 200))
      const run = await runScript(pluginDir, stateDir, ['--list', '--limit', String(limit)])
      const result = parseResult(run)
      if (Array.isArray(result.people)) result.people = result.people.slice(0, limit)
      return result
    },
  })

  tool({
    name: 'douyin_dm_read',
    description: '读取一个抖音私信会话的最近消息。只读，不发送消息；必须提供 peer 或 peer_id，也可使用插件设置里的默认目标。',
    parameters: {
      peer: { type: 'string', description: '会话昵称，必须精确匹配；重名时请改用 peer_id' },
      peer_id: { type: 'string', description: '抖音会话的 sec_uid，优先使用它避免重名误读' },
      limit: { type: 'number', description: '读取最近多少条，默认使用插件设置中的 readLimit' },
    },
    async execute(args) {
      if (cfg.enabled === false) return { ok: false, error: '插件已关闭，请在 DSH 插件设置里打开 enabled' }
      const peer = String(args?.peer || cfg.defaultPeer || '').trim()
      const peerId = String(args?.peer_id || cfg.defaultPeerId || '').trim()
      if (!peer && !peerId) return { ok: false, error: '请提供 peer 或 peer_id；可以先调用 douyin_dm_list' }
      const limit = Math.max(1, Math.min(Number(args?.limit || cfg.readLimit || 30), 100))
      const scriptArgs = ['--read', '--limit', String(limit)]
      if (peer) scriptArgs.push('--to', peer)
      if (peerId) scriptArgs.push('--to-id', peerId)
      return parseResult(await runScript(pluginDir, stateDir, scriptArgs))
    },
  })

  ctx.logger?.info?.('[douyin-dm-reader] 已加载，只读私信工具可用；登录 profile: ' + join(stateDir, 'chrome-profile'))
}



