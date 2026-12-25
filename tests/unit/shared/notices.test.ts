// 同梱する OSS のライセンス一覧（scripts/gen-notices.mjs）が使う純粋な関数（NFR-CI4）
import { describe, expect, it } from 'vitest'
// @ts-expect-error 型の無い .mjs（配布物を作るスクリプトの純粋な関数）
import { licenseFile, licenseName, noticeFile } from '../../../scripts/notices.mjs'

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
})

describe('package.json のライセンスの名前（NFR-CI4）', () => {
  it('文字列はそのまま、古い形（オブジェクト）は JSON', () => {
    expect(licenseName({ name: 'a', license: 'MIT' })).toBe('MIT')
    expect(licenseName({ name: 'a', license: { type: 'MIT' } })).toBe('{"type":"MIT"}')
  })
  it('無い・空なら失敗させる（「undefined」と書いてライセンスの検査を素通りさせない）', () => {
    expect(() => licenseName({ name: 'a' })).toThrow('a')
    expect(() => licenseName({ name: 'a', license: '' })).toThrow('a')
  })
})
