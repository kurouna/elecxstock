// 等幅の中の日本語の字体（FR-V7）: 同梱の Noto Sans JP を別名にし、上下の高さを Noto Sans Mono にそろえる（lib/monoFallback.ts）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { MONO_JP, MONO_METRICS, monoFallbackCss } from '../../../src/renderer/lib/monoFallback'

const modules = join(__dirname, '../../../node_modules')
const jpCss = readFileSync(join(modules, '@fontsource-variable/noto-sans-jp/wght.css'), 'utf8')

/** WOFF（1.0）の表を取り出す（zlib で縮めてあれば戻す） */
function woffTable(file: string, tag: string): Buffer {
  const b = readFileSync(file)
  const n = b.readUInt16BE(12)
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20
    if (b.toString('latin1', e, e + 4) !== tag) continue
    const off = b.readUInt32BE(e + 4)
    const comp = b.readUInt32BE(e + 8)
    const orig = b.readUInt32BE(e + 12)
    const raw = b.subarray(off, off + comp)
    return comp < orig ? inflateSync(raw) : raw
  }
  throw new Error(`no ${tag} in ${file}`)
}

describe('等幅の中の日本語の字体（FR-V7）', () => {
  it('fontsource の Noto Sans JP の @font-face をすべて別名にし、上下の高さを上書きする（ファイルの URL・unicode-range はそのまま）', () => {
    const faces = jpCss.match(/@font-face/g)!.length
    const out = monoFallbackCss(jpCss)
    expect(faces).toBeGreaterThan(100)
    expect(out.match(new RegExp(`font-family: '${MONO_JP}';`, 'g'))).toHaveLength(faces)
    expect(out).not.toContain('Noto Sans JP Variable')
    expect(out.match(/ascent-override: 106\.9%; descent-override: 29\.3%; line-gap-override: 0%;/g)).toHaveLength(faces)
    const urls = (css: string) => css.match(/url\([^)]*\)/g)
    expect(urls(out)).toEqual(urls(jpCss))
    expect(out.match(/unicode-range:[^;]*;/g)).toEqual(jpCss.match(/unicode-range:[^;]*;/g))
  })

  it('そろえる高さは、同梱の Noto Sans Mono の hhea の値（フォントを上げて値が変わったら気づく）', () => {
    const file = join(modules, '@fontsource/noto-sans-mono/files/noto-sans-mono-latin-400-normal.woff')
    const upm = woffTable(file, 'head').readUInt16BE(18)
    const hhea = woffTable(file, 'hhea')
    expect((hhea.readInt16BE(4) / upm) * 100).toBeCloseTo(MONO_METRICS.ascent, 5)
    expect((-hhea.readInt16BE(6) / upm) * 100).toBeCloseTo(MONO_METRICS.descent, 5)
    expect(hhea.readInt16BE(8)).toBe(0) // lineGap も 0（line-gap-override: 0% と同じ）
  })
})
