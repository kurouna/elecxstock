// 持った期間ごとの結果と、今の利回り以上だった月（docs/design-value-band.md §3。L1）。値はすべて架空
import { holdReturns, totalReturnIndex } from '@shared/holdReturns'
import type { YieldPoint } from '@shared/types'
import { type MonthClose, monthsAtOrAbove, shiftMonth } from '@shared/yieldPath'
import { describe, expect, it } from 'vitest'

/** from から n か月の月末の終値（f は月の番号から） */
function closes(from: string, n: number, f: (k: number) => number): MonthClose[] {
  return Array.from({ length: n }, (_, k) => {
    const m = shiftMonth(from, k)
    return { m, d: `${m}-28`, c: f(k) }
  })
}
const TODAY = '2026-11-13'

describe('FR-I12 配当込みの月ごとの値', () => {
  it('権利落ちの月に、配当 ÷ 前の月末の終値の分を戻す（V = V前 × (終値 + 配当) ÷ 終値前）', () => {
    const tr = totalReturnIndex(
      closes('2020-01', 3, () => 100),
      [{ date: '2020-02-26', amount: 5 }],
      '2019-01-01',
      TODAY,
    )
    expect(tr.get('2020-01')).toBe(1)
    expect(tr.get('2020-02')).toBeCloseTo(1.05)
    expect(tr.get('2020-03')).toBeCloseTo(1.05)
  })
  it('始まりは月末が配当の記録の始まり以後の最初の月。今月（途中の値）は使わない', () => {
    const tr = totalReturnIndex(
      closes('2026-06', 6, () => 100),
      [],
      '2026-07-15',
      TODAY,
    )
    expect([...tr.keys()]).toEqual(['2026-07', '2026-08', '2026-09', '2026-10'])
  })
  it('抜けた月の配当は次にある月にまとめる。誤りの点（1 か月だけかけ離れた値）は飛ばす', () => {
    const cs = closes('2020-01', 5, () => 100).filter((c) => c.m !== '2020-03')
    const tr = totalReturnIndex(cs, [{ date: '2020-03-26', amount: 10 }], '2019-01-01', TODAY)
    expect(tr.has('2020-03')).toBe(false)
    expect(tr.get('2020-04')).toBeCloseTo(1.1)
    const g = totalReturnIndex(
      closes('2020-01', 5, (k) => (k === 2 ? 10 : 100)),
      [],
      '2019-01-01',
      TODAY,
    )
    expect(g.has('2020-03')).toBe(false)
    expect(g.get('2020-05')).toBeCloseTo(1)
  })
  it('分割調整済みの終値と配当なら、分割の月も同じ株数の基準でそろう', () => {
    // 1:2 の分割の前後とも調整済み（50 円）。権利落ちの 2 円も調整済み
    const tr = totalReturnIndex(
      closes('2020-01', 3, () => 50),
      [{ date: '2020-02-26', amount: 2 }],
      '2019-01-01',
      TODAY,
    )
    expect(tr.get('2020-03')).toBeCloseTo(1.04)
  })
})

describe('FR-I12 持った期間ごとの結果', () => {
  // 2016-10〜2026-10（121 点・120 か月の間隔）。年 +10% で上がり、2020-03 に −30%
  const cs = closes('2016-10', 121, (k) => 100 * 1.1 ** (k / 12) * (k >= 41 && k < 50 ? 0.7 : 1))
  const tr = totalReturnIndex(cs, [], '2016-01-01', TODAY)
  const tp = totalReturnIndex(
    closes('2016-10', 121, (k) => 100 * 1.05 ** (k / 12)),
    [],
    '2016-01-01',
    TODAY,
  )
  const r = holdReturns(tr, tp)!

  it('1・3・5 年の行。始まりの月の数・重ならない期間の数（120 か月で 5 年は 2）・最後の始まりの月', () => {
    expect(r.from).toBe('2016-10')
    expect(r.to).toBe('2026-10')
    expect(r.rows.map((x) => x.months)).toEqual([12, 36, 60])
    expect(r.rows.map((x) => x.n)).toEqual([109, 85, 61])
    expect(r.rows.map((x) => x.spans)).toEqual([10, 3, 2])
    expect(r.rows[2]!.last).toBe('2021-10')
  })
  it('年率の 10・50・90% 点。上げ続けた期間の真ん中は年 +10% に近い', () => {
    for (const x of r.rows) {
      expect(x.p10).toBeLessThanOrEqual(x.p50)
      expect(x.p50).toBeLessThanOrEqual(x.p90)
    }
    expect(r.rows[2]!.p50).toBeCloseTo(0.1, 2)
  })
  it('いちばん悪かった月: 年率と累計・始まりと終わりの月・同じ月に買った TOPIX の累計', () => {
    const w = r.rows[0]!.worst
    expect(w.total).toBeLessThan(0)
    expect(w.end).toBe(shiftMonth(w.start, 12))
    expect(w.ann).toBeCloseTo(w.total)
    expect(w.topix).toBeCloseTo(0.05, 2)
    const w5 = r.rows[2]!.worst
    expect(w5.ann).toBeCloseTo((1 + w5.total) ** (12 / 60) - 1)
    expect(r.rows[0]!.topix50).toBeCloseTo(0.05, 2)
  })
  it('プラスで終えた月の数', () => {
    expect(r.rows[0]!.win).toBeLessThan(r.rows[0]!.n)
    expect(r.rows[2]!.win).toBe(r.rows[2]!.n)
  })
  it('H か月後を月で引く（月が抜けた系列でも、12 点ではなく 12 か月）', () => {
    const holes = totalReturnIndex(
      cs.filter((c) => c.m !== '2018-05'),
      [],
      '2016-01-01',
      TODAY,
    )
    const h = holdReturns(holes)!
    // 2018-05 を始まり・終わりにする窓（1 年は 2017-05 と 2018-05）が数えられない
    expect(h.rows[0]!.n).toBe(107)
  })
  it('始まりの月が 12 に満たない期間は出さない。どの期間も出なければ null。TOPIX が無い月は null', () => {
    const short = holdReturns(
      totalReturnIndex(
        closes('2024-01', 30, () => 100),
        [],
        '2016-01-01',
        TODAY,
      ),
    )!
    expect(short.rows.map((x) => x.months)).toEqual([12])
    expect(
      holdReturns(
        totalReturnIndex(
          closes('2025-06', 20, () => 100),
          [],
          '2016-01-01',
          TODAY,
        ),
      ),
    ).toBeNull()
    const noT = holdReturns(tr, null)!
    expect(noT.rows[0]!.topix50).toBeNull()
    expect(noT.rows[0]!.worst.topix).toBeNull()
  })
})

describe('FR-I13 今の利回り以上だった月', () => {
  /** 月ごとの点: 価格は price(k)、12 か月の配当は 4 円 */
  const path = (n: number, price: (k: number) => number, div = (_k: number) => 4): YieldPoint[] =>
    Array.from({ length: n }, (_, k) => {
      const m = shiftMonth('2016-10', k)
      return { m, d: `${m}-28`, price: price(k), div12: div(k) }
    })
  it('今の点を数えない。丸めた値で「以上」（等しい月も数える）', () => {
    // 100 円の月（4.00%）が 12、80 円の月（5.00%）が 12、今は 4.00%
    const p = path(25, (k) => (k < 12 ? 100 : 80))
    expect(monthsAtOrAbove(p, 4.001)).toEqual({ k: 24, n: 24, from: '2016-10', to: '2018-09' })
    expect(monthsAtOrAbove(p, 4.5)).toMatchObject({ k: 12, n: 24 })
  })
  it('配当を始めた銘柄は、12 か月の配当が埋まるまでの月を数えない', () => {
    // 最初の 6 か月は無配（12 か月の配当が 0）。その 12 か月後から数える
    const p = path(
      40,
      () => 100,
      (k) => (k < 6 ? 0 : 4),
    )
    const r = monthsAtOrAbove(p, 4)!
    expect(r.from).toBe(shiftMonth('2016-10', 17))
    expect(r.n).toBe(40 - 1 - 17)
  })
  it('価格の誤りの月は数えない', () => {
    const p = path(25, (k) => (k === 5 ? 10 : 100))
    expect(monthsAtOrAbove(p, 4)!.n).toBe(23)
  })
  it('今が無配・月が 12 に満たない・点が無いなら null', () => {
    expect(
      monthsAtOrAbove(
        path(25, () => 100),
        0,
      ),
    ).toBeNull()
    expect(
      monthsAtOrAbove(
        path(10, () => 100),
        4,
      ),
    ).toBeNull()
    expect(monthsAtOrAbove(null, 4)).toBeNull()
    expect(
      monthsAtOrAbove(
        path(
          25,
          () => 100,
          (k) => (k === 24 ? 0 : 4),
        ),
        4,
      ),
    ).toBeNull()
  })
})

describe('FR-I12 TOPIX の真ん中は同じ始まりの月（実装のレビュー）', () => {
  it('TOPIX が行の始まりの月の一部しか無ければ、その行の TOPIX の真ん中は null（いちばん悪かった月の TOPIX は月ごと）', () => {
    const tr = totalReturnIndex(
      closes('2016-10', 121, (k) => 100 * 1.1 ** (k / 12)),
      [],
      '2016-01-01',
      TODAY,
    )
    // TOPIX は 2023-10 から（保存期間の分だけ）
    const tp = totalReturnIndex(
      closes('2023-10', 37, (k) => 100 * 1.05 ** (k / 12)),
      [],
      '2016-01-01',
      TODAY,
    )
    const r = holdReturns(tr, tp)!
    for (const row of r.rows) expect(row.topix50, String(row.months)).toBeNull()
    // 全部の始まりの月を覆えば出す
    const full = totalReturnIndex(
      closes('2016-10', 121, (k) => 100 * 1.05 ** (k / 12)),
      [],
      '2016-01-01',
      TODAY,
    )
    expect(holdReturns(tr, full)!.rows[0]!.topix50).not.toBeNull()
  })
})
