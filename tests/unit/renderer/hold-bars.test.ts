// 銘柄情報の「持った期間ごとの結果」の表（docs/design-value-band.md §3.3。L4）。値はすべて架空

import { hrAxis, hrBar, hrPad, isRef, worstLine } from '@renderer/lib/holdBars'
import { ja } from '@renderer/lib/i18n'
import type { HoldRow } from '@shared/holdReturns'
import { describe, expect, it } from 'vitest'

const row = (o: Partial<HoldRow>): HoldRow => ({
  months: 12,
  n: 109,
  win: 70,
  spans: 10,
  last: '2025-10',
  p10: -0.12,
  p50: 0.08,
  p90: 0.3,
  worst: { ann: -0.23, total: -0.23, start: '2019-04', end: '2020-04', topix: -0.2 },
  topix50: 0.06,
  ...o,
})

describe('FR-I12 持った期間ごとの結果: 棒の軸・余白・位置', () => {
  it('軸は 3 行の 10%・90%・TOPIX の印と 0 を含む', () => {
    const a = hrAxis([row({}), row({ months: 60, p10: 0.02, p90: 0.11, topix50: 0.15 })])
    expect(a.lo).toBeLessThan(-0.12)
    expect(a.hi).toBeGreaterThan(0.3)
    const pos = hrAxis([row({ p10: 0.05, p90: 0.2, topix50: 0.1 })])
    expect(pos.lo).toBeLessThan(0)
  })
  it('余白は両端の文字のいちばん広い幅 + 8px（3 桁の % でもはみ出さない）', () => {
    expect(hrPad([20, 31.2, 18])).toBe(40)
    expect(hrPad([])).toBe(8)
  })
  it('棒は余白の内側に収まり、真ん中・0・TOPIX は 10%〜90% と同じ軸', () => {
    const r = row({ p10: -1, p90: 1.2, p50: 0.5, topix50: 0.1 })
    const a = hrAxis([r])
    const b = hrBar(r, a, 300, 44)
    expect(b.lo).toBeGreaterThanOrEqual(44)
    expect(b.hi).toBeLessThanOrEqual(300 - 44)
    expect(b.lo).toBeLessThan(b.zero)
    expect(b.zero).toBeLessThan(b.topix!)
    expect(b.topix!).toBeLessThan(b.mid)
    expect(hrBar(row({ topix50: null }), a, 300, 44).topix).toBeNull()
  })
  it('重ならない期間が 3 に満たない行は参考', () => {
    expect(isRef(row({ spans: 2 }))).toBe(true)
    expect(isRef(row({ spans: 3 }))).toBe(false)
  })
})

describe('FR-I12 いちばん悪かった月の行', () => {
  it('1 年は累計だけ。3・5 年は年率と累計、TOPIX は年率に直す', () => {
    const one = worstLine(row({}))
    expect(one).toMatchObject({ years: 1, main: -0.23, perYear: false, total: null, topix: -0.2 })
    const five = worstLine(row({ months: 60, worst: { ann: -0.018, total: -0.087, start: '2016-10', end: '2021-10', topix: 0.061 } }))
    expect(five.main).toBe(-0.018)
    expect(five.perYear).toBe(true)
    expect(five.total).toBe(-0.087)
    expect(five.topix!).toBeCloseTo(1.061 ** 0.2 - 1)
    expect(worstLine(row({ worst: { ann: -0.1, total: -0.1, start: '2020-01', end: '2021-01', topix: null } })).topix).toBeNull()
  })
})

describe('FR-I12 FR-I13 文言: 実績を試算・判定の言葉で書かない', () => {
  it('持った期間ごとの結果と今の利回り以上だった月の日本語に「見込み」「確率」「期待」「割安」「買い時」「予測」が入らない', () => {
    const xs = Object.entries(ja).filter(([k]) => k.startsWith('si.hr') || k === 'si.ymon')
    expect(xs.length).toBeGreaterThan(15)
    for (const [k, v] of xs) expect(`${k}: ${v}`).not.toMatch(/見込み|確率|期待|割安|買い時|予測/)
  })
})
