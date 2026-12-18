#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { findBrowser } from '../lib/chrome.mjs'
import { profileDir } from '../lib/paths.mjs'

const browser = findBrowser()
if (!browser) {
  console.log(JSON.stringify({
    ok: false,
    error: '找不到 Chrome、Edge 或 Chromium',
    hint: '可设置 DOUYIN_BROWSER 为浏览器完整路径',
  }, null, 2))
  process.exitCode = 1
} else {
  const profile = profileDir()
  mkdirSync(profile, { recursive: true })
  const child = spawn(browser, [
    '--new-window',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,900',
    '--user-data-dir=' + profile,
    'https://www.douyin.com/chat',
  ], { detached: true, stdio: 'ignore', windowsHide: false })
  child.unref()
  console.log(JSON.stringify({
    ok: true,
    profile,
    pid: child.pid || null,
    hint: '请在刚打开的浏览器窗口里登录抖音；登录完成后关闭该窗口，再让 DSH 调用读取工具。登录态只保存在上述本机 profile，不会导出 Cookie。',
  }, null, 2))
}
