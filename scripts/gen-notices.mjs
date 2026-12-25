// 同梱する OSS のライセンス一覧（THIRD_PARTY_NOTICES.txt）を out/ に書く（§10）。
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { licenseFile, licenseName, noticeFile } from './notices.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
// 製品版に入るもの: 実行時の依存と、renderer に入るライブラリ・フォント
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
// 依存はすべて devDependencies に置き、使うものだけをバンドルに入れる（yahoo-finance2 の MCP 用の依存を配布物に入れないため）
const bundled = [
  'yahoo-finance2',
  'tough-cookie',
  'tldts',
  'tldts-core',
  'zod',
  'fflate',
  'fast-xml-parser',
  'strnum',
  'anynum',
  '@nodable/entities',
  'fast-xml-builder',
  'xml-naming',
  'is-unsafe',
  'path-expression-matcher',
  'lightweight-charts',
  'fancy-canvas',
  'svelte',
  'esm-env',
  '@fontsource-variable/noto-sans-jp',
  '@fontsource/noto-sans-mono',
  'electron',
]
const seen = new Set()
const out = ['elecxstock — third-party notices', '='.repeat(40), '']

function add(name) {
  if (seen.has(name)) return
  seen.add(name)
  const dir = join(root, 'node_modules', name)
  // 黙って飛ばすと、依存から消えた項目や書き間違いに気づけない
  if (!existsSync(join(dir, 'package.json'))) throw new Error(`notices: ${name} が node_modules に無い（bundled を直す）`)
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  // 本文がパッケージに入っていないものは、上流のリポジトリの LICENSE を scripts/notices/<名前>.LICENSE にそのまま置く
  const files = readdirSync(dir)
  const find = (inPackage, ext) =>
    [inPackage && join(dir, inPackage), join(root, 'scripts', 'notices', `${name.replace('/', '__')}.${ext}`)].find(
      (f) => f && existsSync(f),
    )
  const lic = find(licenseFile(files), 'LICENSE')
  if (!lic) throw new Error(`notices: ${name} のライセンスの本文が無い（scripts/notices/ に上流の LICENSE を置く）`)
  out.push(`${name} ${p.version} — ${licenseName(p)}`)
  out.push('-'.repeat(40))
  out.push(readFileSync(lic, 'utf8').trim())
  // Apache-2.0 §4(d): NOTICE があれば中身も入れる。パッケージに入っていないもの（lightweight-charts）は scripts/notices/<名前>.NOTICE に上流のまま置く
  const notice = find(noticeFile(files), 'NOTICE')
  if (notice) out.push('', 'NOTICE:', readFileSync(notice, 'utf8').trim())
  out.push('', '')
  // バンドルに入る推移的な依存は bundled に並べる（yahoo-finance2 の MCP 用の依存は入らない）
}
for (const n of [...Object.keys(pkg.dependencies ?? {}), ...bundled]) add(n)
writeFileSync(join(root, 'out', 'THIRD_PARTY_NOTICES.txt'), out.join('\n'))
console.log(`notices: ${seen.size} packages`)
