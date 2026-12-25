// 同梱する OSS のライセンス一覧を作るための純粋な関数。書き出すのは scripts/gen-notices.mjs（テストは tests/unit/shared/notices.test.ts）

/** ファイル名は大文字・小文字を区別しない（Windows では通り、Linux の CI では見つからない、を防ぐ）。いくつもあれば名前の順で最初のもの */
const pick = (files, re) => files.filter((f) => re.test(f)).sort()[0]

/** パッケージのフォルダのファイル名から、ライセンスの本文を選ぶ */
export const licenseFile = (files) => pick(files, /^licen[cs]e(\.(md|txt))?$/i)
/** 同じく NOTICE（Apache-2.0 §4(d)） */
export const noticeFile = (files) => pick(files, /^notice(\.(md|txt))?$/i)

/** package.json のライセンスの名前。無ければ失敗させる（check-licenses.mjs は名前だけを見るので、素通りさせない） */
export function licenseName(p) {
  if (!p.license) throw new Error(`notices: ${p.name} の package.json に license が無い`)
  return typeof p.license === 'string' ? p.license : JSON.stringify(p.license)
}
