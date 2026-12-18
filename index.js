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
  defaultPeerUid: z.string().default('').extra('volatile', true),
  readLimit: z.natural().default(30).extra('volatile', true),
})

const textOutput = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
}

const safeJson = (value) => {
  try { return JSON.parse(JSON.stringify(value)) } catch { return String(value) }
}

function runChild(command, args, env, timeout) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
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

function runScript(pluginDir, stateDir, args, timeout = 180000) {
  const file = join(pluginDir, 'tools', 'dm-read.mjs')
  if (!existsSync(file)) return Promise.resolve({ status: -1, stdout: '', stderr: '缺少 tools/dm-read.mjs' })
  return runChild(process.execPath, [file, ...args], {
    ...process.env,
    DOUYIN_DM_HOME: stateDir,
    DOUYIN_HOME: stateDir,
  }, timeout)
}

function pythonBin(stateDir) {
  const candidates = [
    String(process.env.DOUYIN_PYTHON || '').trim(),
    join(stateDir, '.venv', 'Scripts', 'python.exe'),
    join(stateDir, '.venv', 'bin', 'python'),
    'python',
  ]
  return candidates.find((p) => p === 'python' || (p && existsSync(p))) || 'python'
}

function runPython(pluginDir, stateDir, args, timeout = 30000) {
  const file = join(pluginDir, 'tools', 'im-http.py')
  if (!existsSync(file)) return Promise.resolve({ status: -1, stdout: '', stderr: '缺少 tools/im-http.py' })
  return runChild(pythonBin(stateDir), [file, ...args], {
    ...process.env,
    DOUYIN_DM_HOME: stateDir,
    DOUYIN_HOME: stateDir,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  }, timeout)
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

function normalizeHttpRead(result, peerId, peerUid) {
  const hit = result?.matched
  if (!result?.ok || !hit) return null
  const messages = Array.isArray(hit.messages) ? hit.messages : []
  return {
    ok: true,
    mode: 'read',
    via: 'http',
    read_only: true,
    verified_open: true,
    peer: hit.nickname || undefined,
    peer_id: peerId || hit.sec_uid || undefined,
    peer_uid: peerUid || hit.peer_uid || undefined,
    count: messages.length,
    messages,
    note: '复用了本机 dsh-douyin-scroll 的 Cookie 读取通道；没有复制或上传 Cookie。',
  }
}

export function apply(ctx, inputConfig = {}) {
  const pluginDir = dirname(fileURLToPath(import.meta.url))
  let stateDir = String(process.env.DOUYIN_DM_HOME || '').trim()
  try {
    const pathGetter = ctx?.get?.('dshHomePath')
    if (!stateDir && typeof pathGetter === 'function') {
      const legacy = String(pathGetter('douyin-duty') || '')
      const current = String(pathGetter('douyin-dm-reader') || '')
      stateDir = existsSync(join(legacy, 'chrome-profile')) ? legacy : current
    } else if (!stateDir && typeof pathGetter === 'string' && pathGetter) {
      const legacy = join(pathGetter, 'douyin-duty')
      stateDir = existsSync(join(legacy, 'chrome-profile')) ? legacy : join(pathGetter, 'douyin-dm-reader')
    }
  } catch {}
  if (!stateDir) stateDir = homeDir()
  process.env.DOUYIN_DM_HOME = stateDir
  const defaults = { enabled: true, defaultPeer: '', defaultPeerId: '', defaultPeerUid: '', readLimit: 30 }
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
    description: '列出当前已登录抖音账号能看到的私信会话。优先复用本机现有抖音 Cookie，只读，不发送消息。',
    parameters: {
      limit: { type: 'number', description: '最多返回多少个会话，默认 100' },
    },
    async execute(args) {
      if (cfg.enabled === false) return { ok: false, error: '插件已关闭，请在 DSH 插件设置里打开 enabled' }
      const limit = Math.max(1, Math.min(Number(args?.limit || 100), 200))
      const http = parseResult(await runPython(pluginDir, stateDir, ['--read', '--limit', String(Math.min(limit, 60))]))
      if (http.ok && Array.isArray(http.conversations)) {
        const conversations = http.conversations.slice(0, limit).map((c) => {
          const messages = Array.isArray(c.messages) ? c.messages : []
          const latest = messages[messages.length - 1] || {}
          return {
            peer_uid: c.peer_uid || '',
            conversation_id: c.conv_id || '',
            type: c.type,
            message_count: c.message_count || messages.length,
            latest_from: latest.from || '',
            latest_at: latest.at || '',
            preview: String(latest.text || '').slice(0, 120),
          }
        })
        return {
          ok: true,
          mode: 'list',
          via: 'http',
          read_only: true,
          count: conversations.length,
          total: Number(http.conversation_count || conversations.length),
          conversations,
          hint: '优先使用返回的 peer_uid 读取；如果已有 sec_uid，也可以传 peer_id。',
        }
      }
      const browser = parseResult(await runScript(pluginDir, stateDir, ['--list', '--limit', String(limit)]))
      if (Array.isArray(browser.people)) browser.people = browser.people.slice(0, limit)
      return browser
    },
  })

  tool({
    name: 'douyin_dm_read',
    description: '读取一个抖音私信会话的最近消息。优先使用 peer_uid 或 peer_id，昵称只在浏览器通道中精确匹配；只读，不发送消息。',
    parameters: {
      peer: { type: 'string', description: '会话昵称，必须精确匹配；重名时不要只用昵称' },
      peer_id: { type: 'string', description: '抖音会话的 sec_uid' },
      peer_uid: { type: 'string', description: '从 douyin_dm_list 返回的数字 peer_uid，HTTP 通道可直接使用' },
      limit: { type: 'number', description: '读取最近多少条，默认使用插件设置中的 readLimit' },
    },
    async execute(args) {
      if (cfg.enabled === false) return { ok: false, error: '插件已关闭，请在 DSH 插件设置里打开 enabled' }
      const peer = String(args?.peer || cfg.defaultPeer || '').trim()
      const peerId = String(args?.peer_id || cfg.defaultPeerId || '').trim()
      const peerUid = String(args?.peer_uid || cfg.defaultPeerUid || '').trim()
      if (!peer && !peerId && !peerUid) return { ok: false, error: '请提供 peer、peer_id 或 peer_uid；可以先调用 douyin_dm_list' }
      const limit = Math.max(1, Math.min(Number(args?.limit || cfg.readLimit || 30), 60))

      if (peerId || peerUid) {
        const httpArgs = ['--read', '--limit', String(limit)]
        if (peerId) httpArgs.push('--peer-sec-uid', peerId)
        if (peerUid) httpArgs.push('--peer-uid', peerUid)
        const http = parseResult(await runPython(pluginDir, stateDir, httpArgs))
        const fast = normalizeHttpRead(http, peerId, peerUid)
        if (fast) return fast
      }

      const browserArgs = ['--read', '--limit', String(limit)]
      if (peer) browserArgs.push('--to', peer)
      if (peerId) browserArgs.push('--to-id', peerId)
      return parseResult(await runScript(pluginDir, stateDir, browserArgs))
    },
  })

  ctx.logger?.info?.('[douyin-dm-reader] 已加载，只读私信工具可用；数据目录: ' + stateDir)
}


