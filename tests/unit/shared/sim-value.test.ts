// 配当シミュレータの評価額の幅と下落シナリオ（docs/design-value-band.md §2.2・§2.3。L1）。値はすべて架空
import { addDays, isTradingDay } from '@shared/calendar'
import { buildPx, decCloses } from '@shared/sim/backtest'
import {
  backYear,
  bandOf,
  bandsOf,
  clampRatio,
  dropYear,
  type PriceItem,
  priceRatios,
  type StressItem,
  VALUE_MIN_DRAWS,
  yearRatio,
} from '@shared/sim/forecast'
import { type SimStock, simulate } from '@shared/sim/run'
import { DEFAULT_SIM } from '@shared/sim/types'
import type { Dividend } from '@shared/types'
import { describe, expect, it } from 'vitest'

const TODAY = '2026-11-13'
const yrs = (o: Record<number, number>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]))
/** 2017〜2025 年の配当の記録（帯を引ける年は 2018〜2025 の 8 年） */
const POOL: StressItem[] = [
  {
    id: 'A',
    s17: '銀行',
    years: yrs({ 2017: 10, 2018: 10, 2019: 10, 2020: 5, 2021: 10, 2022: 11, 2023: 12, 2024: 12, 2025: 13 }),
    from: 2016,
  },
  {
    id: 'B',
    s17: '銀行',
    years: yrs({ 2017: 10, 2018: 10, 2019: 11, 2020: 9, 2021: 10, 2022: 11, 2023: 11, 2024: 12, 2025: 12 }),
    from: 2016,
  },
]
const line = (n: number, v = 100) => Array.from({ length: n }, () => v)
/** 12 月の終値: start から、年ごとに倍率 g(y) で動く */
const decOf = (from: number, to: number, start: number, g: (y: number) => number) => {
  const m = new Map<number, number>()
  let c = start
  for (let y = from; y <= to; y++) {
    if (y > from) c *= g(y)
    m.set(y, c)
  }
  return m
}
/** 架空の年ごとの揺れ（2020 年に下げる） */
const wave = (y: number) => [1.12, 0.85, 1.2, 0.7, 1.3, 1.05, 0.95, 1.15, 1.02, 0.9][y % 10]!

describe('FR-SIM13 評価額の幅（配当の帯と同じ抽選。株価の伸びは銘柄ごとに除く）', () => {
  it('株価の材料を足しても、配当の帯の値は変わらない（同じ乱数の列）', () => {
    const parts = [
      { id: 'A', s17: '銀行', line: line(10) },
      { id: 'B', s17: '銀行', line: line(10) },
    ]
    const a = bandOf(parts, POOL, 2026, 'seed')
    const b = bandsOf(parts, POOL, 2026, 'seed', { pv: [1e6, 1e6], amount: 2e6, ratio: (y) => [wave(y), wave(y + 3)] })
    expect(b.band).toEqual(a)
    expect(b.value).not.toBeNull()
  })
  it('伸びの違う 2 銘柄でも、各年の 50% 点は今の評価額 + 配当の累計の ±2% に入る（群と 1 銘柄）', () => {
    // A は年 +25%、B は年 −15% の勢い。除かなければ群の真ん中は年を追うごとにずれる
    const ratio = (y: number) => [1.25 * wave(y), 0.85 * wave(y + 5)]
    const g = bandsOf(
      [
        { id: 'A', s17: '銀行', line: line(10) },
        { id: 'B', s17: '銀行', line: line(10) },
      ],
      POOL,
      2026,
      's',
      { pv: [1e6, 1e6], amount: 2e6, ratio },
    ).value!
    for (let t = 0; t < 10; t++) {
      const expected = 2e6 + 200 * (t + 1)
      expect(Math.abs(g.p50[t]! / expected - 1)).toBeLessThan(0.02)
      expect(g.p10[t]!).toBeLessThanOrEqual(g.p50[t]!)
      expect(g.p50[t]!).toBeLessThanOrEqual(g.p90[t]!)
    }
    // 10 年目は幅が広がる
    expect(g.p90[9]! - g.p10[9]!).toBeGreaterThan(g.p90[0]! - g.p10[0]!)
    const one = bandsOf([{ id: 'A', s17: '銀行', line: line(10) }], POOL, 2026, 's', {
      pv: [1e6],
      amount: 1e6,
      ratio: (y) => [ratio(y)[0]!],
    }).value!
    for (let t = 0; t < 10; t++) expect(Math.abs(one.p50[t]! / (1e6 + 100 * (t + 1)) - 1)).toBeLessThan(0.02)
  })
  it('10 年で打ち切る（試算の期間が 20 年でも、幅は 10 年分）。期間が 5 年なら 5 年分', () => {
    const p = { pv: [1e6], amount: 1e6, ratio: (y: number) => [wave(y)] }
    const v20 = bandsOf([{ id: 'A', s17: '銀行', line: line(20) }], POOL, 2026, 's', p).value!
    expect(v20.shown).toBe(10)
    expect(v20.p50.length).toBe(10)
    const v5 = bandsOf([{ id: 'A', s17: '銀行', line: line(5) }], POOL, 2026, 's', p).value!
    expect(v5.shown).toBe(5)
  })
  it(`引ける年が ${VALUE_MIN_DRAWS} 年に満たなければ幅は null（配当の帯と引ける年は出る）。材料が無ければ null`, () => {
    const short = POOL.map((i) => ({ ...i, from: 2021 }))
    const r = bandsOf([{ id: 'A', s17: '銀行', line: line(10) }], short, 2026, 's', { pv: [1e6], amount: 1e6, ratio: (y) => [wave(y)] })
    expect(r.years.length).toBeLessThan(VALUE_MIN_DRAWS)
    expect(r.band).not.toBeNull()
    expect(r.value).toBeNull()
    expect(bandsOf([{ id: 'A', s17: '銀行', line: line(10) }], POOL, 2026, 's').value).toBeNull()
  })
  it('無配（配当 0）でも 0 で割らない。株価の分だけで描き、真ん中の通りは丸めの誤差で「下回った」に入らない', () => {
    const v = bandsOf([{ id: 'A', s17: '銀行', line: line(5, 0) }], POOL, 2026, 's', { pv: [1e6], amount: 1e6, ratio: (y) => [wave(y)] })
      .value!
    for (const x of [...v.p10, ...v.p50, ...v.p90]) expect(Number.isFinite(x)).toBe(true)
    expect(v.p50[0]!).toBeCloseTo(1e6, 0)
    // 1 年目は値が引ける年の数（8）しかない。真ん中の年より上の通りは数えない
    expect(v.below[0]!).toBeLessThan(600)
    expect(v.below[0]!).toBeGreaterThan(0)
  })
  it('元本を下回った通りは、元本より小さい通りの数（0〜1,000）', () => {
    const v = bandsOf([{ id: 'A', s17: '銀行', line: line(5) }], POOL, 2026, 's', { pv: [1e6], amount: 1e6, ratio: (y) => [wave(y)] })
      .value!
    for (const b of v.below) {
      expect(b).toBeGreaterThanOrEqual(0)
      expect(b).toBeLessThanOrEqual(1000)
    }
    // 元本をずっと高く置けば、ほとんどの通りが下回る
    const hi = bandsOf([{ id: 'A', s17: '銀行', line: line(5) }], POOL, 2026, 's', { pv: [1e6], amount: 5e6, ratio: (y) => [wave(y)] })
      .value!
    expect(hi.below[0]!).toBe(1000)
  })
  it('同じ入力なら同じ結果（種を固定）', () => {
    const run = () =>
      bandsOf([{ id: 'A', s17: '銀行', line: line(5) }], POOL, 2026, 'x', { pv: [1e6], amount: 1e6, ratio: (y) => [wave(y)] })
    expect(run()).toEqual(run())
  })
})

describe('FR-SIM13 株価の前年比（異常値・中央値で埋める）', () => {
  it('12 月の終値の比。どちらかが無い・0 以下・有限でなければ null。0.01〜100 で切る', () => {
    expect(yearRatio(yrs({ 2019: 100, 2020: 80 }), 2020)).toBeCloseTo(0.8)
    expect(yearRatio(yrs({ 2020: 80 }), 2020)).toBeNull()
    expect(yearRatio(yrs({ 2019: 0, 2020: 80 }), 2020)).toBeNull()
    expect(yearRatio(yrs({ 2019: -5, 2020: 80 }), 2020)).toBeNull()
    expect(yearRatio(yrs({ 2019: 100, 2020: Number.NaN }), 2020)).toBeNull()
    expect(yearRatio(yrs({ 2019: 100, 2020: 0.0001 }), 2020)).toBe(0.01)
    expect(yearRatio(yrs({ 2019: 1, 2020: 1e6 }), 2020)).toBe(100)
    expect(clampRatio(0.5)).toBe(0.5)
  })
  it('自分 → 17 業種の中央値 → 市場全体の中央値。出どころを返す', () => {
    const pool: PriceItem[] = [
      { id: 'X', s17: '銀行', dec: yrs({ 2019: 100, 2020: 70 }) },
      { id: 'Y', s17: '銀行', dec: yrs({ 2019: 100, 2020: 90 }) },
      { id: 'Z', s17: '商社', dec: yrs({ 2019: 100, 2020: 120 }) },
    ]
    const r = priceRatios(pool, 2020, [
      { id: 'A', s17: '銀行', dec: yrs({ 2019: 100, 2020: 50 }) },
      { id: 'B', s17: '銀行', dec: yrs({ 2020: 100 }) },
      { id: 'C', s17: '電機', dec: new Map() },
    ])
    expect(r[0]).toEqual({ r: 0.5, src: 'own' })
    expect(r[1]).toEqual({ r: 0.8, src: 's17' })
    expect(r[2]).toEqual({ r: 0.9, src: 'market' })
  })
  it('価格の系列から 12 月の終値（月次の点は月の初めの日付、日足は 12 月の最後の日）', () => {
    const daily: { d: string; c: number }[] = []
    for (let d = '2024-11-25'; d <= '2025-01-10'; d = addDays(d, 1)) if (isTradingDay(d)) daily.push({ d, c: Number(d.slice(8, 10)) })
    const px = buildPx(
      [
        { d: '2022-12-01', c: 500 },
        { d: '2023-12-01', c: 600 },
      ],
      daily,
    )
    const m = decCloses(px)
    expect(m.get(2022)).toBe(500)
    expect(m.get(2023)).toBe(600)
    expect(m.get(2024)).toBe(30)
  })
})

describe('FR-SIM13 下落シナリオ（TOPIX の最悪の年を 1 年目に当てる）', () => {
  it('TOPIX の前年比がいちばん低い年（今年より前。同じなら新しい年）。無ければ null', () => {
    const long = (o: Record<number, number>) => {
      // 2001〜2025 年の 12 月の終値（既定は毎年 +2%）に、o の年の値を上書きする
      const m = new Map<number, number>()
      let c = 100
      for (let y = 2001; y <= 2025; y++) {
        c *= 1.02
        m.set(y, c)
      }
      for (const [y, v] of Object.entries(o)) m.set(Number(y), v * (m.get(Number(y) - 1) ?? 100))
      return m
    }
    expect(dropYear(long({ 2008: 0.58, 2020: 0.9 }), 2026)).toMatchObject({ year: 2008, ratio: expect.closeTo(0.58, 6) })
    expect(dropYear(long({ 2008: 0.6, 2021: 0.6 }), 2026)?.year).toBe(2021)
    expect(dropYear(yrs({ 2025: 100, 2026: 10 }), 2026)).toBeNull()
    expect(dropYear(new Map(), 2026)).toBeNull()
  })
  it('配当の累計で元本に戻る年。届かなければ null、1 年目の配当が 0 なら数えない', () => {
    expect(backYear(600, [100, 200, 300, 400], 1000)).toBe(4)
    // 1 年目の評価額が元本を下回らなければ 0（戻る年を数えない）
    expect(backYear(1000, [100], 1000)).toBe(0)
    expect(backYear(1200, [0, 0], 1000)).toBe(0)
    expect(backYear(100, [100, 200], 1000)).toBeNull()
    expect(backYear(600, [0, 0, 0, 0, 0], 1000)).toBeNull()
  })
})

describe('FR-SIM13 組み立て（sim.run の結果）', () => {
  const daily = (from: string, to: string, f: (d: string) => number) => {
    const out: { d: string; c: number }[] = []
    for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) out.push({ d, c: f(d) })
    return out
  }
  const semi = (fromYear: number, toYear: number, amount = 10): Dividend[] => {
    const out: Dividend[] = []
    for (let y = fromYear; y <= toYear; y++)
      for (const m of ['03', '09']) {
        let d = `${y}-${m}-27`
        while (!isTradingDay(d)) d = addDays(d, 1)
        out.push({ date: d, amount })
      }
    return out
  }
  /** 2001 年からの月次（12 月は decOf の値）と 2023 年からの日足 */
  const stock = (id: string, dec: Map<number, number>, divs = semi(2016, 2026), from = 2001): SimStock => ({
    id,
    kind: id === 'ETF' ? 'etf' : 'stock',
    market: 'P',
    sector33: '銀行業',
    px: buildPx(
      [...dec].filter(([y]) => y >= from && y < 2023).map(([y, c]) => ({ d: `${y}-12-01`, c })),
      daily('2023-01-04', TODAY, (d) => dec.get(Number(d.slice(0, 4))) ?? dec.get(2025)!),
    ),
    divs,
    divFrom: '2016-01-01',
  })
  const etf = stock(
    'ETF',
    decOf(2001, 2025, 1000, (y) => (y === 2008 ? 0.58 : wave(y))),
  )
  const pool: PriceItem[] = [
    { id: 'P1', s17: '銀行', dec: decOf(2001, 2025, 100, (y) => (y === 2008 ? 0.5 : wave(y))) },
    { id: 'P2', s17: '銀行', dec: decOf(2001, 2025, 100, (y) => (y === 2008 ? 0.6 : wave(y + 1))) },
  ]
  const base = { today: TODAY, total: 1, members: () => [], stressPool: POOL, settings: { ...DEFAULT_SIM, horizon: 20 as const } }

  it('評価額の幅・下落シナリオ・今の評価額・引ける年が入る。うち受け取った配当（真ん中）は年ごとの累計と同じ', () => {
    const r = simulate({
      ...base,
      etf,
      pricePool: pool,
      stocks: [
        stock(
          'A',
          decOf(2001, 2025, 1000, (y) => (y === 2008 ? 0.7 : wave(y))),
        ),
      ],
    })
    const f = r.fwd
    expect(f.draws).toBe(8)
    expect(f.value0).toBeCloseTo(DEFAULT_SIM.amount)
    expect(f.value?.shown).toBe(10)
    expect(f.drop?.year).toBe(2008)
    // 1 銘柄で自分の前年比がある
    expect(f.drop?.src).toBe('own')
    expect(f.drop!.v1).toBeLessThan(f.value0)
    expect(f.drop!.back).toBeGreaterThan(1)
    expect(f.filled).toEqual({ stocks: 0, years: 0 })
    expect(f.value!.p50[4]! / (f.value0 + f.years[4]!.cum)).toBeCloseTo(1, 1)
  })
  it('上場の浅い銘柄は、引いた年のうち前年比の無い年を業種の中央値で補い、数える。下落の年も業種から', () => {
    const r = simulate({ ...base, etf, pricePool: pool, stocks: [stock('N', decOf(2022, 2025, 1000, wave), semi(2016, 2026), 2022)] })
    // 引く年 2018〜2025 のうち、2023〜2025 の 3 年だけ自分の値がある（2022 年 12 月から）
    expect(r.fwd.filled).toEqual({ stocks: 1, years: 5 })
    expect(r.fwd.drop?.src).toBe('s17')
    expect(r.fwd.drop!.v1 / r.fwd.value0).toBeCloseTo(0.55, 2)
  })
  it('無配なら元本に戻る年は null（下落シナリオの評価額は出す）', () => {
    // 2008 年に下げる銘柄（上げた年なら 1 年目も元本を下回らず、戻る年は 0）
    const r = simulate({
      ...base,
      etf,
      pricePool: pool,
      stocks: [
        stock(
          'A',
          decOf(2001, 2025, 1000, (y) => (y === 2008 ? 0.7 : wave(y))),
          [],
        ),
      ],
    })
    expect(r.fwd.y1).toBe(0)
    expect(r.fwd.drop?.back).toBeNull()
    expect(r.fwd.drop!.v1).toBeGreaterThan(0)
    expect(r.fwd.value).not.toBeNull()
  })
  it('下落の年に上がった銘柄は、1 年目も元本を下回らない（戻る年は 0）', () => {
    const r = simulate({
      ...base,
      etf,
      pricePool: pool,
      stocks: [
        stock(
          'A',
          decOf(2001, 2025, 1000, (y) => (y === 2008 ? 1.1 : wave(y))),
        ),
      ],
    })
    expect(r.fwd.drop!.v1).toBeGreaterThan(r.fwd.value0)
    expect(r.fwd.drop!.back).toBe(0)
  })
  it('TOPIX 連動 ETF が無ければ下落シナリオは null。母集団が無ければ幅も下落シナリオも null', () => {
    const r = simulate({ ...base, etf: null, pricePool: pool, stocks: [stock('A', decOf(2001, 2025, 1000, wave))] })
    expect(r.fwd.drop).toBeNull()
    expect(r.fwd.value).not.toBeNull()
    const n = simulate({ ...base, etf, stocks: [stock('A', decOf(2001, 2025, 1000, wave))] })
    expect(n.fwd.value).toBeNull()
    expect(n.fwd.drop).toBeNull()
  })
  it('ETF を選んだときも自分の前年比を使う（母集団に入っていなくても）', () => {
    const r = simulate({ ...base, etf, pricePool: pool, stocks: [etf] })
    expect(r.fwd.drop?.src).toBe('own')
    expect(r.fwd.filled.stocks).toBe(0)
  })
})

describe('FR-SIM13 下落シナリオは値下がりの年だけ・長い価格があるときだけ（実装のレビュー）', () => {
  const dec = (from: number, to: number, g: (y: number) => number) => {
    const m = new Map<number, number>()
    let c = 100
    for (let y = from; y <= to; y++) {
      c *= g(y)
      m.set(y, c)
    }
    return m
  }
  it('どの年も上がった（前年比が 1 以上）なら null', () => {
    expect(
      dropYear(
        dec(2001, 2025, () => 1.05),
        2026,
      ),
    ).toBeNull()
  })
  it('TOPIX 連動 ETF の 12 月の終値が日足の 3 年分しかない（月次系列がまだ無い）なら null', () => {
    expect(
      dropYear(
        dec(2023, 2025, (y) => (y === 2024 ? 0.8 : 1.1)),
        2026,
      ),
    ).toBeNull()
  })
})

describe('FR-SIM13 FR-SIM11 保有のときの評価額の幅（元本は今の評価額）', () => {
  it('今の評価額と元本が同じ。下回った通り・元本に戻る年は今の評価額と比べる', () => {
    const daily2 = (from: string, to: string, c: number) => {
      const out: { d: string; c: number }[] = []
      for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) out.push({ d, c })
      return out
    }
    const decs = new Map<number, number>()
    let c = 1000
    for (let y = 2001; y <= 2022; y++) {
      c *= y === 2008 ? 0.6 : 1.03
      decs.set(y, c)
    }
    const st: SimStock = {
      id: 'A',
      kind: 'stock',
      market: 'P',
      sector33: '銀行業',
      px: buildPx(
        [...decs].map(([y, v]) => ({ d: `${y}-12-01`, c: v })),
        daily2('2023-01-04', TODAY, 1500),
      ),
      divs: [
        { date: '2025-03-27', amount: 30 },
        { date: '2025-09-26', amount: 30 },
        { date: '2026-03-27', amount: 30 },
        { date: '2026-09-28', amount: 30 },
      ],
      divFrom: '2016-01-01',
    }
    const r = simulate({
      today: TODAY,
      total: 1,
      members: () => [],
      stressPool: POOL,
      settings: { ...DEFAULT_SIM, horizon: 20 },
      stocks: [st],
      etf: st,
      pricePool: [{ id: 'P', s17: '銀行', dec: decs }],
      held: new Map([['A', { qty: 200, net: 1 }]]),
    })
    const f = r.fwd
    expect(f.held).toBe(true)
    expect(f.amount).toBeCloseTo(200 * 1500)
    expect(f.value0).toBeCloseTo(f.amount)
    expect(f.value).not.toBeNull()
    expect(f.drop?.year).toBe(2008)
    expect(f.drop!.v1).toBeCloseTo(f.value0 * 0.6, 0)
    // 1 年目の配当 200 株 × 60 円 = 12,000 円。下げた 40% を埋めるのは 10 年目
    expect(f.drop!.back).toBe(10)
  })
})
