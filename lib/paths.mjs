/**
 * lib/paths.mjs —— 插件里**唯一**的路径来源
 * ============================================================================
 * 为什么要有这个文件：
 *   2026-10-22 之前，`tools/` 下 5 个 Python + 12 个 Node 脚本各自写死了
 *   `<DSH_HOME>\douyin-dm-reader` 和 `C:\Program Files\Google\Chrome`。
 *   那是"某台机器上的脚本"，不是插件 —— 换台设备全挂，而且是**静默**挂
 *   （fallback 到别人的 D 盘，报一个莫名其妙的 ENOENT）。
 *
 * 规矩（写死，别再破）：
 *   ① 家目录只认 `DOUYIN_DM_HOME`（宿主 `index.js` 从 `stateDirOf(ctx)` 注入）。
 *      没有就报错退出 —— **绝不**回落到任何写死的盘符。
 *   ② 插件包目录从本文件位置推出来，不写死。
 *   ③ 端口等运行时状态写 `$DOUYIN_DM_HOME/runtime.json`，别的脚本读它，别各自写死。
 * ============================================================================
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))

/** 插件包根目录（lib/ 的上一层） */
export const pluginDir = () => resolve(HERE, '..')

/**
 * 插件家目录 —— **唯一入口**。
 * 顺序：DOUYIN_DM_HOME → 已有的 DSH_HOME/douyin-duty profile → DSH_HOME/douyin-dm-reader
 * 全都没有就抛错（不要猜，猜出来的路径一定是错的）。
 */
export function homeDir({ create = true } = {}) {
  const fromEnv = String(process.env.DOUYIN_DM_HOME || '').trim()
  let dir = fromEnv
  if (!dir) {
    const dshHome = String(process.env.DSH_HOME || join(homedir(), '.dsh')).trim()
    const legacy = join(dshHome, 'douyin-duty')
    const legacyProfile = join(legacy, 'chrome-profile')
    dir = existsSync(legacyProfile) ? legacy : join(dshHome, 'douyin-dm-reader')
  }
  if (!dir) throw new Error('拿不到插件家目录：请设置环境变量 DOUYIN_DM_HOME')
  dir = resolve(dir)
  if (create) mkdirSync(dir, { recursive: true })
  return dir
}

export const profileDir = () => join(homeDir(), 'chrome-profile')
export const runtimeFile = () => join(homeDir(), 'runtime.json')
export const configFile = () => join(homeDir(), 'config.json')
export const outDir = () => { const d = join(homeDir(), 'out'); mkdirSync(d, { recursive: true }); return d }


export function readRuntime() {
  try { return JSON.parse(readFileSync(runtimeFile(), 'utf8').replace(/^\uFEFF/, '')) || {} } catch { return {} }
}

export function writeRuntime(patch) {
  const next = { ...readRuntime(), ...(patch || {}) }
  try { writeFileSync(runtimeFile(), JSON.stringify(next, null, 2), 'utf8') } catch { /* optional */ }
  return next
}


