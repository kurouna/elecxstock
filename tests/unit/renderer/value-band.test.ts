// 配当シミュレータの「評価額の幅」のカード（docs/design-value-band.md §2.4。L4）。値はすべて架空

import { basisNotes } from '@renderer/lib/divsim'
import { en, ja } from '@renderer/lib/i18n'
import { dropRead, valChart, valCross, valNote, valRead, valYear } from '@renderer/lib/valueBand'
import type { SimResult } from '@shared/sim/types'
import { DEFAULT_SIM } from '@shared/sim/types'
import { describe, expect, it } from 'vitest'

const value = (shown: number) => ({
  p10: Array.from({ length: shown }, (_, i) => 2.6e6 - i * 3e4),
  p50: Array.from({ length: shown }, (_, i) => 3e6 + (i + 1) * 9e4),
  p90: Array.from({ length: shown }, (_, i) => 3.4e6 + i * 2e5),
  below: Array.from({ length: shown }, (_, i) => 300 - i * 20),
  years: 9,
  shown,
})
const years = (h: number) => Array.from({ length: h }, (_, i) => ({ year: i + 1, value: 9e4, stress: 8e4, cum: 9e4 * (i + 1) }))
const fwdOf = (o: Partial<SimResult['fwd']> = {}): SimResult['fwd'] => ({
  amount: 3e6,
  held: false,
  rows: [],
  y1: 9e4,
  yieldOnPrincipal: 0.03,
  cum: 9e4 * 20,
  stress: null,
  stressY1: 0,
  paybackYears: 34,
  stressDiff: null,
  years: years(20),
  months: new Array(12).fill(0),
  band: null,
  draws: 9,
  value0: 3e6,
  value: value(10),
  drop: { year: 2008, ratio: 0.58, v1: 1.8e6, back: 14, src: null, drawn: false },
  filled: { stocks: 0, years: 0 },
  ...o,
})

describe('FR-SIM13 評価額の幅: 見出しの年と十字線（年の番号で年ごとの見込みと共有）', () => {
  it('十字線が無ければ min(5, 描いた年数) 年目。11 年目より後を指すと 10 年目に留めて打ち切りの印', () => {
    expect(valYear(-1, 10)).toEqual({ i: 4, capped: false })
    expect(valYear(-1, 3)).toEqual({ i: 2, capped: false })
    expect(valYear(7, 10)).toEqual({ i: 7, capped: false })
    expect(valYear(15, 10)).toEqual({ i: 9, capped: true })
  })
  it('評価額の幅のカードの ← → Home End は 10 年目で止まる。最初の ← → は 1 年目から', () => {
    expect(valCross(-1, 'ArrowRight', 10)).toBe(0)
    expect(valCross(-1, 'ArrowLeft', 10)).toBe(0)
    expect(valCross(8, 'ArrowRight', 10)).toBe(9)
    expect(valCross(9, 'ArrowRight', 10)).toBe(9)
    expect(valCross(15, 'ArrowLeft', 10)).toBe(8)
    expect(valCross(3, 'End', 10)).toBe(9)
    expect(valCross(3, 'Home', 10)).toBe(0)
    expect(valCross(2, 'ArrowRight', 10, true)).toBe(7)
  })
  it('見出しの値: 下側・元本比・上側・うち受け取った配当（真ん中）は年ごとの見込みの累計と同じ', () => {
    const r = valRead(fwdOf(), 4)
    expect(r.year).toBe(5)
    expect(r.lo).toBe(2.6e6 - 4 * 3e4)
    expect(r.rel).toBeCloseTo((2.6e6 - 4 * 3e4) / 3e6 - 1)
    expect(r.hi).toBe(3.4e6 + 4 * 2e5)
    expect(r.recv).toBe(9e4 * 5)
    expect(r.below).toBe(220)
  })
})

describe('FR-SIM13 評価額の幅: 図の座標', () => {
  it('今の点（左端）から 10 年目まで。元本の線・目盛りは範囲の中。狭すぎれば null', () => {
    const g = valChart(fwdOf(), 600, 260)!
    expect(g.n).toBe(10)
    expect(g.x(-1)).toBe(g.pad.l)
    expect(g.x(9)).toBeCloseTo(600 - g.pad.r)
    expect(g.area.startsWith(`M${g.x(-1).toFixed(1)}`)).toBe(true)
    expect(g.base).toBeGreaterThan(g.pad.t)
    expect(g.base).toBeLessThan(260 - g.pad.b)
    for (const t of g.ticks) expect(g.y(t)).toBeGreaterThanOrEqual(g.pad.t - 1e-6)
    expect(g.indexAt(g.x(3))).toBe(3)
    expect(g.indexAt(-50)).toBe(0)
    expect(g.indexAt(9999)).toBe(9)
    expect(valChart(fwdOf(), 40, 260)).toBeNull()
    expect(valChart(fwdOf({ value: null }), 600, 260)).toBeNull()
  })
})

describe('FR-SIM13 下落シナリオの行', () => {
  const drop = (o: Partial<NonNullable<SimResult['fwd']['drop']>>) => ({
    year: 2008,
    ratio: 0.58,
    v1: 1.8e6,
    back: 14,
    src: null,
    drawn: false,
    ...o,
  })
  it('1 年目の評価額と今との比・元本に戻る年。無ければ null', () => {
    const d = dropRead(fwdOf())!
    expect(d.rel).toBeCloseTo(-0.4)
    expect(d.back).toEqual({ kind: 'year', n: 14 })
    expect(dropRead(fwdOf({ drop: null }))).toBeNull()
  })
  it('戻る年の書き分け: 1 年目も元本を下回らない ／ 無配 ／ N 年目 ／ 期間の中では戻らない', () => {
    expect(dropRead(fwdOf({ drop: drop({ v1: 3.1e6, back: 0 }) }))!.back).toEqual({ kind: 'above' })
    // 下回らないなら、無配でも「下回らない」
    expect(dropRead(fwdOf({ y1: 0, drop: drop({ v1: 3.1e6, back: 0 }) }))!.back).toEqual({ kind: 'above' })
    expect(dropRead(fwdOf({ y1: 0, drop: drop({ back: null }) }))!.back).toEqual({ kind: 'noDiv' })
    expect(dropRead(fwdOf({ drop: drop({ back: null }) }))!.back).toEqual({ kind: 'never' })
  })
})

describe('FR-SIM13 前提のカードの文（評価額の幅）', () => {
  const res = (fwd: SimResult['fwd']): SimResult => ({
    asOf: '2026-11-13',
    base: '2023-11-13',
    settings: DEFAULT_SIM,
    ids: ['JP:8058'],
    total: 1,
    excluded: [],
    stale: [],
    past: null,
    fwd,
    reitShare: 0,
    etfMissing: false,
    glitch: null,
  })
  const keys = (f: SimResult['fwd']) => basisNotes(res(f), 'fwd', false).map((n) => n.k)
  it('幅があれば、引き直しの説明・遅れ・生存者・売るときの税・下落シナリオの説明', () => {
    const k = keys(fwdOf())
    for (const x of ['sim.n.valueBand', 'sim.n.valueLag', 'sim.n.valueSurvivor', 'sim.n.valueTax', 'sim.n.drop']) expect(k).toContain(x)
  })
  it('引ける年が 10 に満たない: 下落シナリオの年が引く年に入っていなければ後半も出す', () => {
    expect(keys(fwdOf())).toContain('sim.n.valueShortDrop')
    const k = keys(fwdOf({ drop: { year: 2020, ratio: 0.9, v1: 2.5e6, back: 6, src: null, drawn: true } }))
    expect(k).toContain('sim.n.valueShort')
    expect(k).not.toContain('sim.n.valueShortDrop')
  })
  it('埋めた年: 1 銘柄は年の数、群は銘柄の数', () => {
    const row = {
      id: 'JP:8058',
      price: 1,
      shares: 1,
      d0: 1,
      years: 5,
      growth5: null,
      y1: 1,
      g: 0,
      r: 1,
      rSrc: 'own' as const,
      exMonths: [],
      months: [],
      short: false,
    }
    expect(keys(fwdOf({ rows: [row], filled: { stocks: 1, years: 5 } }))).toContain('sim.n.valueFilledOne')
    expect(keys(fwdOf({ rows: [row, { ...row, id: 'JP:8001' }], filled: { stocks: 2, years: 0 } }))).toContain('sim.n.valueFilled')
  })
  it('幅も下落シナリオも無ければ、評価額の文は出さない', () => {
    const k = keys(fwdOf({ value: null, drop: null, draws: 0 }))
    expect(k.some((x) => x.startsWith('sim.n.value'))).toBe(false)
  })
})

describe('FR-SIM13 文言: 試算を予測・確率と読ませない', () => {
  it('評価額の幅・下落シナリオの日本語に「予測」「確率」「ストレス」が入らない', () => {
    const xs = Object.entries(ja).filter(
      ([k]) => k.startsWith('sim.val') || k.startsWith('sim.drop') || k.startsWith('sim.n.value') || k === 'sim.n.drop',
    )
    expect(xs.length).toBeGreaterThan(20)
    for (const [k, v] of xs) expect(`${k}: ${v}`).not.toMatch(/予測|確率|ストレス/)
  })
})

describe('FR-SIM13 評価額の幅を描かないときの文（実装のレビュー。判定をコンポーネントに書かない）', () => {
  it('引ける年が 6 年未満なら年の数、足りていても材料が無ければ株価の記録の文。古い月次系列があれば取り直しの案内', () => {
    expect(valNote(fwdOf({ value: null, draws: 2 }), 1564)).toEqual({ key: 'sim.val.none', n: 2, stale: 1564 })
    expect(valNote(fwdOf({ value: null, draws: 8 }), 0)).toEqual({ key: 'sim.val.noData', n: 8, stale: 0 })
    expect(valNote(fwdOf({ value: null, draws: 0 }), undefined)).toEqual({ key: 'sim.val.none', n: 0, stale: 0 })
  })
})

describe('FR-SIM13 FR-I12 FR-I13 英語の文に日本語の括弧・波ダッシュが入らない（実装のレビュー）', () => {
  it('評価額の幅・下落シナリオ・持った期間ごとの結果・今の利回り以上だった月の英語の文', () => {
    const xs = Object.entries(en).filter(([k]) => /^(sim\.val|sim\.drop|sim\.n\.value|sim\.n\.drop|si\.hr|si\.ymon)/.test(k))
    expect(xs.length).toBeGreaterThan(30)
    for (const [k, v] of xs) expect(`${k}: ${v}`).not.toMatch(/[（）〜]/)
  })
  it('範囲・比・累計の文は、日本語と英語のそれぞれの書き方を文言に持つ（画面に「（」「〜」を直に書かない）', () => {
    for (const k of ['sim.val.rel', 'sim.val.range', 'si.hr.span', 'si.hr.worstTotal', 'si.ymonRange'] as const) {
      expect(ja[k], k).toBeTruthy()
      expect(en[k], k).toBeTruthy()
    }
    expect(ja['sim.val.rel']).toMatch(/^（.*）$/)
    expect(en['sim.val.rel']).toMatch(/^\(.*\)$/)
  })
})
