#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const required = [
  'package.json', 'index.js', 'cordis.patch.yml', 'lib/hostdeps.mjs', 'lib/paths.mjs',
  'lib/chrome.mjs', 'tools/login.mjs', 'tools/dm-read.mjs', 'tools/_home.py', 'tools/im-http.py', 'README.md',
]
const missing = required.filter((file) => !existsSync(join(root, file)))
if (missing.length) {
  console.error('缺少文件：' + missing.join(', '))
  process.exit(1)
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (pkg.name !== 'dsh-douyin-dm-reader' || pkg.type !== 'module') throw new Error('package.json 基本字段不正确')
for (const file of ['index.js', 'lib/hostdeps.mjs', 'lib/paths.mjs', 'lib/chrome.mjs', 'tools/login.mjs', 'tools/dm-read.mjs', 'tools/_home.py', 'tools/im-http.py']) {
  if (!readFileSync(join(root, file), 'utf8').trim()) throw new Error(file + ' 为空')
}
console.log('selfcheck passed: ' + required.length + ' files present')

