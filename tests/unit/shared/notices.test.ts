// 同梱する OSS のライセンス一覧（scripts/gen-notices.mjs）が使う純粋な関数（NFR-CI4）
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 型の無い .mjs（配布物を作るスクリプトの純粋な関数）
import { fileNames, incompatible, licenseFile, licenseName, noticeFile } from '../../../scripts/notices.mjs'

describe('同梱する OSS のライセンスのファイルを探す（NFR-CI4）', () => {
  it('大文字・小文字、綴り（LICENCE）、拡張子の違いによらず見つける（ファイル名を区別する Linux でも同じ結果）', () => {
    for (const f of ['LICENSE', 'license', 'License.md', 'license.md', 'LICENSE.MD', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'licence.txt'])
      expect(licenseFile(['README.md', f, 'package.json'])).toBe(f)
  })
  it('似た名前のソースなどは選ばず、無ければ undefined', () => {
    expect(licenseFile(['license.js', 'license-checker.md', 'LICENSES', 'README.md'])).toBeUndefined()
    expect(licenseFile([])).toBeUndefined()
  })
  it('いくつもあるときは、並びによらず同じものを選ぶ', () => {
    expect(licenseFile(['LICENSE.txt', 'LICENSE'])).toBe('LICENSE')
    expect(licenseFile(['LICENSE', 'LICENSE.txt'])).toBe('LICENSE')
  })
  it('NOTICE も同じように見つける（Apache-2.0 §4(d)。黙って落とさない）', () => {
    for (const f of ['NOTICE', 'NOTICE.txt', 'notice.md']) expect(noticeFile(['LICENSE', f])).toBe(f)
    expect(noticeFile(['notice.js', 'LICENSE'])).toBeUndefined()
  })
  it('同じ名前のフォルダは選ばない（本文として読むと EISDIR で落ちる）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'elecxstock-notices-'))
    try {
      mkdirSync(join(dir, 'LICENSE'))
      mkdirSync(join(dir, 'notice'))
      writeFileSync(join(dir, 'license.txt'), 'MIT')
      expect(licenseFile(fileNames(dir))).toBe('license.txt')
      expect(noticeFile(fileNames(dir))).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('package.json のライセンスの名前（NFR-CI4）', () => {
  it('文字列はそのまま、古い形（オブジェクト）は JSON', () => {
    expect(licenseName({ name: 'a', license: 'MIT' })).toBe('MIT')
    expect(licenseName({ name: 'a', license: { type: 'MIT' } })).toBe('{"type":"MIT"}')
  })
  it('無い・空なら失敗させる（「undefined」と書いてライセンスの検査を素通りさせない）', () => {
    expect(() => licenseName({ name: 'a' })).toThrow('a')
    for (const license of ['', '   ', null]) expect(() => licenseName({ name: 'a', license })).toThrow('a')
  })
})

describe('MIT と両立しないライセンスを見つける（NFR-CI4）', () => {
  it('GPL・AGPL・LGPL・SSPL を、版の書き方（GPL-3.0・GPLv3・GPL3）や正式名によらず見つける', () => {
    for (const l of [
      'GPL-3.0',
      'GPL-2.0-or-later',
      'GPLv3',
      'GPL3',
      'gplv2',
      'AGPL-3.0-only',
      'AGPLv3',
      'LGPL-2.1',
      'LGPLv2.1',
      'SSPL-1.0',
      'SSPLv1',
      'GNU GPLv3',
      'GNU General Public License',
      '(MIT AND GPLv3)',
      '{"type":"GPLv3"}',
    ])
      expect(incompatible(l), l).toBe(true)
  })
  it('今使っているものなど、両立するライセンスは通す', () => {
    for (const l of ['MIT', 'BSD-3-Clause', 'Apache-2.0', 'OFL-1.1', 'ISC', '0BSD', '(MIT OR Apache-2.0)'])
      expect(incompatible(l), l).toBe(false)
  })
})
