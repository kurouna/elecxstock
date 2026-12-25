// 同梱する OSS のライセンス一覧を作る・確かめるための関数。使うのは scripts/gen-notices.mjs と scripts/check-licenses.mjs（テストは tests/unit/shared/notices.test.ts）
import { readdirSync } from 'node:fs'

/** ファイル名は大文字・小文字を区別しない（Windows では通り、Linux の CI では見つからない、を防ぐ）。いくつもあれば名前の順で最初のもの */
const pick = (files, re) => files.filter((f) => re.test(f)).sort()[0]

/** パッケージのフォルダのファイル名から、ライセンスの本文を選ぶ */
export const licenseFile = (files) => pick(files, /^licen[cs]e(\.(md|txt))?$/i)
/** 同じく NOTICE（Apache-2.0 §4(d)） */
export const noticeFile = (files) => pick(files, /^notice(\.(md|txt))?$/i)

/** package.json のライセンスの名前。無ければ失敗させる（check-licenses.mjs は名前だけを見るので、素通りさせない） */
export function licenseName(p) {
  const name = typeof p.license === 'string' ? p.license.trim() : p.license && JSON.stringify(p.license)
  if (!name) throw new Error(`notices: ${p.name} の package.json に license が無い`)
  return name
}

/** パッケージのフォルダにあるファイルの名前（フォルダは除く） */
export const fileNames = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => e.name)

/** MIT の配布物に入れられないライセンス（GPL・AGPL・LGPL・SSPL）の名前か。版が続く書き方（GPLv3）や正式名（GNU …）も見つける */
export const incompatible = (license) => /\b([AL]?GPL|SSPL|GNU\b)/i.test(license)
