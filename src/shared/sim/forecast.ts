// 配当シミュレータのこれから（試算。docs/design-simulator.md §5.2）。純粋関数。
// 予想ではなく、過去の実績の機械的な延長（横ばいと減配のストレス）。
import { addYears } from '../calendar'
import { dpsBlocks } from '../folio'
import type { Dividend, JstDate } from '../types'

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * 1 年の 1 株配当 D₀（直近 N 回の権利落ちの合計。N は直近 2 年の回数から。FR-PF7 と同じ数え方）。
 * J-REIT は回ごとの直近 4 回の中央値 × 年の回数（売却益による一時的な増配をならす）。直近 1 年に権利落ちが無ければ 0（無配）。
 * years は記録の年数（N 回で区切った年のうち、配当のある年の数）
 */
export function annualOf(divs: Dividend[], asOf: JstDate, reit: boolean): { d0: number; perYear: number; years: number } {
  const b = dpsBlocks(divs, asOf, 10)
  const years = b.dps.filter((v) => v != null && v > 0).length
  if (!b.last.length) return { d0: 0, perYear: b.perYear, years }
  if (reit) {
    const xs = divs.filter((d) => d.date <= asOf && d.amount > 0).sort((a, c) => (a.date < c.date ? -1 : 1))
    return { d0: (median(xs.slice(-4).map((d) => d.amount)) ?? 0) * b.perYear, perYear: b.perYear, years }
  }
  return { d0: b.dps.at(-1) ?? 0, perYear: b.perYear, years }
}

/** 直近 1 年の権利落ち（古い順） */
export function lastYearEvents(divs: Dividend[], asOf: JstDate): Dividend[] {
  const y1 = addYears(asOf, -1)
  return divs.filter((d) => d.date > y1 && d.date <= asOf && d.amount > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/**
 * D₀ を月（権利落ちの月。0 が 1 月）に配る割合: 直近 1 年の回ごとの実績の比（均等割りしない）。
 * J-REIT は月ごとに直近 4 回の中で同じ月の回の中央値の比。配当が無ければすべて 0
 */
export function monthShares(divs: Dividend[], asOf: JstDate, reit: boolean): number[] {
  const out = new Array<number>(12).fill(0)
  const last = lastYearEvents(divs, asOf)
  if (!last.length) return out
  if (reit) {
    const xs = divs
      .filter((d) => d.date <= asOf && d.amount > 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .slice(-4)
    for (const m of new Set(last.map((d) => Number(d.date.slice(5, 7)) - 1)))
      out[m] = median(xs.filter((d) => Number(d.date.slice(5, 7)) - 1 === m).map((d) => d.amount)) ?? 0
  } else for (const d of last) out[Number(d.date.slice(5, 7)) - 1]! += d.amount
  const sum = out.reduce((a, b) => a + b, 0)
  return sum > 0 ? out.map((x) => x / sum) : out.fill(0)
}

/** 暦年（権利落ち日で数える）ごとの 1 株配当の合計 */
export function yearTotals(divs: Dividend[]): Map<number, number> {
  const m = new Map<number, number>()
  for (const d of divs) {
    const y = Number(d.date.slice(0, 4))
    m.set(y, (m.get(y) ?? 0) + d.amount)
  }
  return m
}

/** ストレスの年を選ぶ材料: 銘柄ごとの年の合計と、記録の始まりの年（その年は年途中なので使わない） */
export interface StressItem {
  id: string
  /** 17 業種（J-REIT は 'REIT'。業種が無ければ null） */
  s17: string | null
  years: Map<number, number>
  from: number
}
/** y−1 年と y 年の両方に、まる 1 年分の記録があるか（記録の始まりの年・今年は使わない） */
const covered = (i: StressItem, y: number, thisYear: number) => i.from < y - 1 && y < thisYear

/**
 * 減配のストレスの年（§5.2.1）: 市場全体（両方の年に記録のある銘柄の和）の前年比がいちばん低い年。
 * 両方の年に記録のある銘柄が全体の 50% に満たない年は候補にしない。同じ前年比なら新しい年
 */
export function pickStressYear(pool: StressItem[], thisYear: number): { year: number; ratio: number } | null {
  if (!pool.length) return null
  const first = Math.min(...pool.map((i) => i.from))
  let best: { year: number; ratio: number } | null = null
  for (let y = first + 2; y < thisYear; y++) {
    let cur = 0
    let prev = 0
    let n = 0
    for (const i of pool) {
      if (!covered(i, y, thisYear)) continue
      n++
      cur += i.years.get(y) ?? 0
      prev += i.years.get(y - 1) ?? 0
    }
    if (n < pool.length * 0.5 || !(prev > 0)) continue
    const ratio = cur / prev
    if (!best || ratio <= best.ratio + 1e-12) best = { year: y, ratio }
  }
  return best
}

/**
 * 銘柄ごとのストレスの前年比 r: 両方の年に記録があり前の年が 0 でなければ実績、無ければ 17 業種の中央値、
 * それも無ければ市場全体の中央値。どれも無ければ 1（減らさない）
 */
export function stressRatios(
  pool: StressItem[],
  year: number,
  targets: { id: string; s17: string | null }[],
  thisYear = Number.POSITIVE_INFINITY,
): Map<string, { r: number; src: 'own' | 's17' | 'market' | 'none' }> {
  const own = new Map<string, number>()
  const by17 = new Map<string, number[]>()
  const all: number[] = []
  for (const i of pool) {
    const prev = i.years.get(year - 1) ?? 0
    if (!covered(i, year, thisYear) || !(prev > 0)) continue
    const r = (i.years.get(year) ?? 0) / prev
    own.set(i.id, r)
    all.push(r)
    if (i.s17) by17.set(i.s17, [...(by17.get(i.s17) ?? []), r])
  }
  const mkt = median(all)
  const m17 = new Map([...by17].map(([k, v]) => [k, median(v)!]))
  const out = new Map<string, { r: number; src: 'own' | 's17' | 'market' | 'none' }>()
  for (const t of targets) {
    const o = own.get(t.id)
    if (o != null) out.set(t.id, { r: o, src: 'own' })
    else if (t.s17 && m17.has(t.s17)) out.set(t.id, { r: m17.get(t.s17)!, src: 's17' })
    else if (mkt != null) out.set(t.id, { r: mkt, src: 'market' })
    else out.set(t.id, { r: 1, src: 'none' })
  }
  return out
}

// ---------------- 伸びを見込む（§5.2。P2 の最初の切り口） ----------------
/** 伸びを見込むときに、自分の値と業種の値を混ぜる重みの分母（w = n/(n+5)） */
const SHRINK_K = 5
/** 伸びの打ち切り（年率 ±10%） */
const GROWTH_CAP = 0.1
/** 伸びを毎年弱める割合 */
const GROWTH_DECAY = 0.8

/** Theil–Sen の傾き（2 点ずつの傾きの中央値。外れ値（記念配当など）に強い）。横は番号（1 年ずつ）。2 点に満たなければ null */
export function theilSen(ys: number[]): number | null {
  const sl: number[] = []
  for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length; j++) sl.push((ys[j]! - ys[i]!) / (j - i))
  return median(sl)
}
/** 0 より大きい値が最後まで続く部分（無配の年をはさんだら、その後だけ） */
function trailingPositive(xs: (number | null)[]): number[] {
  const out: number[] = []
  for (let i = xs.length - 1; i >= 0; i--) {
    const v = xs[i]
    if (v == null || !(v > 0)) break
    out.unshift(v)
  }
  return out
}
/**
 * 自分の伸び（年率の対数）: 直近 N 回の権利落ちで区切った年の 1 株配当（最大 10 年）の対数に Theil–Sen を当てる。
 * 0 より大きい年が 4 年に満たなければ null（期間不足）。n は使った年の数
 */
export function ownGrowth(divs: Dividend[], asOf: JstDate): { g: number | null; n: number } {
  const ys = trailingPositive(dpsBlocks(divs, asOf, 10).dps)
  if (ys.length < 4) return { g: null, n: ys.length }
  return { g: theilSen(ys.map(Math.log)), n: ys.length }
}
/** 業種の値を出すための、母集団の銘柄の伸び（暦年の合計。記録の始まりの年と今年は使わない） */
export function poolGrowth(i: StressItem, thisYear: number): number | null {
  const xs: number[] = []
  for (let y = i.from + 1; y < thisYear; y++) xs.push(i.years.get(y) ?? 0)
  const ys = trailingPositive(xs)
  return ys.length < 4 ? null : theilSen(ys.map(Math.log))
}
/** 記録が短いほど業種の値に寄せ（w = n/(n+5)）、±10% で打ち切る。自分の値が無ければ業種の値 */
export function shrinkGrowth(own: number | null, n: number, sector: number): number {
  const w = own == null ? 0 : n / (n + SHRINK_K)
  const g = w * (own ?? 0) + (1 - w) * sector
  return Math.max(-GROWTH_CAP, Math.min(GROWTH_CAP, g))
}
/** t 年目の倍率: exp(g·Σ_{s=1..t} 0.8ˢ)（伸びを毎年 0.8 倍ずつ弱める） */
export function growthFactor(g: number, t: number): number {
  let s = 0
  for (let k = 1; k <= t; k++) s += GROWTH_DECAY ** k
  return Math.exp(g * s)
}
/** 元本に届く年数の上限（これより先は「届かない」） */
const PAYBACK_MAX = 200
/** 毎年の額（t 年目 → 円）の累計が元本に届く最初の年。上限までに届かない・元本が 0 なら null */
export function paybackYears(valueAt: (t: number) => number, amount: number): number | null {
  if (!(amount > 0)) return null
  let cum = 0
  for (let t = 1; t <= PAYBACK_MAX; t++) {
    cum += valueAt(t)
    if (cum >= amount) return t
  }
  return null
}

// ---------------- 帯（10・50・90%。§5.2。P2） ----------------
/** 帯の抽選の回数 */
const BAND_DRAWS = 1000
/** 文字列から種（同じ入力なら同じ結果） */
function seedOf(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
/** 文字列の種から、種つきの乱数（mulberry32。帯・偶然との比較） */
export const seededRng = (seed: string): (() => number) => rng(seedOf(seed))
/** 種つきの乱数（mulberry32） */
function rng(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const quantile = (sorted: Float64Array, q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!
export interface Band {
  p10: number[]
  p50: number[]
  p90: number[]
  /** 累計の 10・50・90% */
  c10: number[]
  c50: number[]
  c90: number[]
  /** 引いた暦年の数 */
  years: number
}
/** 帯を引ける暦年（両方の年に記録のある銘柄が全体の 50% 以上の年。記録の始まりの年の 2 年後から今年の前まで） */
export function bandYears(pool: StressItem[], thisYear: number): number[] {
  if (!pool.length) return []
  const first = Math.min(...pool.map((i) => i.from))
  const years: number[] = []
  for (let y = first + 2; y < thisYear; y++) {
    const n = pool.filter((i) => covered(i, y, thisYear)).length
    if (n >= pool.length * 0.5) years.push(y)
  }
  return years
}

/**
 * 帯（§5.2）: 試算の年ごとに過去の暦年を 1 つ引き、その年の各銘柄の前年比（無ければ 17 業種の中央値 → 市場全体の中央値）を
 * 全銘柄に同時に当てる（一斉の減配を残す）。前年比の対数の全期間・全銘柄の平均を引いて伸びを除き、50% 点を選んだ方式の線（line）に
 * そろえる。1,000 回・種は固定。引ける年（両方の年に記録のある銘柄が 50% 以上）が無ければ null
 */
export function bandOf(
  parts: { id: string; s17: string | null; line: number[] }[],
  pool: StressItem[],
  thisYear: number,
  seed: string,
): Band | null {
  return bandsOf(parts, pool, thisYear, seed).band
}

/** 評価額の幅（docs/design-value-band.md §2.2）。年ごと（長さ shown）の評価額 + 受け取った配当の 10・50・90% 点と、元本を下回った通りの数 */
export interface ValueBand {
  p10: number[]
  p50: number[]
  p90: number[]
  below: number[]
  /** 引いた暦年の数 */
  years: number
  /** 描いた年数（min(試算の期間, 10)） */
  shown: number
}
/** 評価額の幅の材料: 銘柄ごとの今の評価額（株数 × 今日の終値）と、引く年ごとの株価の前年比（銘柄の順） */
export interface PriceShock {
  pv: number[]
  ratio: (year: number) => number[]
  /** 元本（下回ったかを数える） */
  amount: number
}
/** 評価額の幅を描く年数の上限（年を独立に引くので、長いほど少ない年の偏りが効く。§2.2） */
export const VALUE_YEARS = 10
/** 引ける年がこれより少なければ評価額の幅を出さない（§2.2） */
export const VALUE_MIN_DRAWS = 6
/** 前年比の範囲（対数を取る前に切る。§2.2 の 3） */
export const clampRatio = (r: number): number => Math.min(100, Math.max(0.01, r))

/**
 * 配当の帯と評価額の幅を同じ抽選で回す（§2.2 の 7）。株価の倍率は乱数を使わないので、price を渡しても配当の帯の値は変わらない。
 * 評価額: 株価の前年比から銘柄ごとに自分の対数の平均を引き（伸びを除く）、年ごとに株価の分の 50% 点を今の評価額に合わせ直し、
 * 配当の帯と同じ倍率に合わせた配当の累計を足す。引ける年が VALUE_MIN_DRAWS に満たない・price が無ければ value は null
 */
export function bandsOf(
  parts: { id: string; s17: string | null; line: number[] }[],
  pool: StressItem[],
  thisYear: number,
  seed: string,
  price?: PriceShock,
): { band: Band | null; value: ValueBand | null; years: number[] } {
  const H = parts[0]?.line.length ?? 0
  if (!pool.length || !parts.length || !H) return { band: null, value: null, years: [] }
  const years = bandYears(pool, thisYear)
  if (!years.length) return { band: null, value: null, years }
  const targets = parts.map((p) => ({ id: p.id, s17: p.s17 }))
  // 銘柄 × 年の前年比（0 は 1% として対数を取る）
  const ratio = years.map((y) => {
    const m = stressRatios(pool, y, targets, thisYear)
    return parts.map((p) => Math.max(0.01, m.get(p.id)?.r ?? 1))
  })
  let sum = 0
  for (const row of ratio) for (const r of row) sum += Math.log(r)
  const mu = Math.exp(sum / (ratio.length * parts.length))
  const shock = ratio.map((row) => row.map((r) => r / mu))
  // 株価: 銘柄ごとに自分の対数の平均を引く（§2.2 の 4）
  const usePrice = !!price && years.length >= VALUE_MIN_DRAWS
  const S = usePrice ? Math.min(H, VALUE_YEARS) : 0
  let pshock: number[][] = []
  if (usePrice) {
    const pr = years.map((y) => price.ratio(y).map(clampRatio))
    const muP = parts.map((_, i) => Math.exp(pr.reduce((a, row) => a + Math.log(row[i]!), 0) / pr.length))
    pshock = pr.map((row) => row.map((r, i) => r / muP[i]!))
  }
  const next = rng(seedOf(seed))
  const vals = Array.from({ length: H }, () => new Float64Array(BAND_DRAWS))
  const cums = Array.from({ length: H }, () => new Float64Array(BAND_DRAWS))
  const pvals = Array.from({ length: S }, () => new Float64Array(BAND_DRAWS))
  const mult = new Float64Array(parts.length)
  const pmult = new Float64Array(parts.length)
  for (let k = 0; k < BAND_DRAWS; k++) {
    mult.fill(1)
    pmult.fill(1)
    let cum = 0
    for (let t = 0; t < H; t++) {
      const j = Math.floor(next() * shock.length)
      const s = shock[j]!
      let v = 0
      for (let i = 0; i < parts.length; i++) {
        mult[i]! *= s[i]!
        v += parts[i]!.line[t]! * mult[i]!
      }
      cum += v
      vals[t]![k] = v
      cums[t]![k] = cum
      if (t < S) {
        const ps = pshock[j]!
        let pv = 0
        for (let i = 0; i < parts.length; i++) {
          pmult[i]! *= ps[i]!
          pv += price!.pv[i]! * pmult[i]!
        }
        pvals[t]![k] = pv
      }
    }
  }
  const out: Band = { p10: [], p50: [], p90: [], c10: [], c50: [], c90: [], years: years.length }
  const value: ValueBand | null = usePrice ? { p10: [], p50: [], p90: [], below: [], years: years.length, shown: S } : null
  const pv0 = usePrice ? price.pv.reduce((a, b) => a + b, 0) : 0
  let lineCum = 0
  for (let t = 0; t < H; t++) {
    const line = parts.reduce((a, p) => a + p.line[t]!, 0)
    lineCum += line
    // 評価額は、配当の累計を並べ替える前に回ごとに足す（並べ替えると回の対応が崩れる）
    if (value && t < S) {
      const cmid = quantile(Float64Array.from(cums[t]!).sort(), 0.5)
      const sc = cmid > 0 ? lineCum / cmid : 0
      const pmid = quantile(Float64Array.from(pvals[t]!).sort(), 0.5)
      const sp = pmid > 0 ? pv0 / pmid : 0
      const tot = new Float64Array(BAND_DRAWS)
      let below = 0
      // 丸めの誤差で真ん中の回を「下回った」に数えない（無配の 1 年目は値が引ける年の数しかない。§2.2 の 7）
      const floor = price!.amount * (1 - 1e-9)
      for (let k = 0; k < BAND_DRAWS; k++) {
        tot[k] = pvals[t]![k]! * sp + cums[t]![k]! * sc
        if (tot[k]! < floor) below++
      }
      tot.sort()
      value.p10.push(quantile(tot, 0.1))
      value.p50.push(quantile(tot, 0.5))
      value.p90.push(quantile(tot, 0.9))
      value.below.push(below)
    }
    const v = vals[t]!.sort()
    const c = cums[t]!.sort()
    // 50% 点を選んだ方式の線にそろえる（分母が 0 なら帯も 0）
    const sv = quantile(v, 0.5) > 0 ? line / quantile(v, 0.5) : 0
    const sc = quantile(c, 0.5) > 0 ? lineCum / quantile(c, 0.5) : 0
    out.p10.push(quantile(v, 0.1) * sv)
    out.p50.push(quantile(v, 0.5) * sv)
    out.p90.push(quantile(v, 0.9) * sv)
    out.c10.push(quantile(c, 0.1) * sc)
    out.c50.push(quantile(c, 0.5) * sc)
    out.c90.push(quantile(c, 0.9) * sc)
  }
  return { band: out, value, years }
}

// ---------------------------------------------------------------- 株価の前年比（評価額の幅・下落シナリオ。docs/design-value-band.md §2.2・§2.3）
/** 中央値のための母集団: 銘柄ごとの年 → 12 月の終値 */
export interface PriceItem {
  id: string
  s17: string | null
  dec: Map<number, number>
}
/** y 年の株価の前年比（y 年 12 月 ÷ y−1 年 12 月）。どちらかが無い・0 以下・有限でなければ null（§2.2 の 3） */
export function yearRatio(dec: Map<number, number>, y: number): number | null {
  const a = dec.get(y - 1)
  const b = dec.get(y)
  if (a == null || b == null || !(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null
  return clampRatio(b / a)
}
export type RatioSrc = 'own' | 's17' | 'market'
/**
 * y 年の銘柄ごとの株価の前年比: 自分の前年比 → 17 業種の中央値 → 市場全体の中央値（母集団から）。どれも無ければ 1（動かさない）と 'market'。
 * targets の dec は選んだ銘柄の価格から作る（ETF など母集団に無い銘柄も自分の値を持てる）
 */
export function priceRatios(
  pool: PriceItem[],
  y: number,
  targets: { id: string; s17: string | null; dec: Map<number, number> }[],
): { r: number; src: RatioSrc }[] {
  const by17 = new Map<string, number[]>()
  const all: number[] = []
  for (const i of pool) {
    const r = yearRatio(i.dec, y)
    if (r == null) continue
    all.push(r)
    if (i.s17) by17.set(i.s17, [...(by17.get(i.s17) ?? []), r])
  }
  const mkt = median(all)
  return targets.map((t) => {
    const own = yearRatio(t.dec, y)
    if (own != null) return { r: own, src: 'own' as const }
    const m17 = t.s17 ? median(by17.get(t.s17) ?? []) : null
    if (m17 != null) return { r: m17, src: 's17' as const }
    return { r: mkt ?? 1, src: 'market' as const }
  })
}
/** 下落シナリオの年を選ぶのに要る、TOPIX 連動 ETF の前年比の年数（月次系列が無く日足の数年分しかないときに、浅い下げの年を選ばない） */
export const DROP_MIN_YEARS = 15
/**
 * 下落シナリオの年（§2.3）: TOPIX 連動 ETF の 12 月から 12 月への前年比がいちばん低い年（今年より前。同じなら新しい年）。
 * 前年比が DROP_MIN_YEARS 年に満たない（長い価格が無い）・いちばん低い年でも下がっていない（1 以上）なら null（実装のレビュー）
 */
export function dropYear(etfDec: Map<number, number>, thisYear: number): { year: number; ratio: number } | null {
  let best: { year: number; ratio: number } | null = null
  let n = 0
  for (const y of [...etfDec.keys()].sort((a, b) => a - b)) {
    if (y >= thisYear) continue
    const r = yearRatio(etfDec, y)
    if (r == null) continue
    n++
    if (!best || r <= best.ratio + 1e-12) best = { year: y, ratio: r }
  }
  return best && n >= DROP_MIN_YEARS && best.ratio < 1 ? best : null
}
/**
 * 株価が戻らなくても、配当の累計で元本に戻る年（§2.3）: v1 + cum(t) ≥ amount の最初の t（horizon まで）。
 * 1 年目の評価額が元本を下回らなければ 0。1 年目の配当が 0・届かなければ null
 */
export function backYear(v1: number, cums: number[], amount: number): number | null {
  if (v1 >= amount) return 0
  if (!(cums[0]! > 0)) return null
  for (let t = 0; t < cums.length; t++) if (v1 + cums[t]! >= amount) return t + 1
  return null
}

/**
 * 直線トレンド試算（参考。§5.2）: Excel の FORECAST.LINEAR と同じ最小二乗の直線を、年ごとの値（横は 0, 1, 2 …）に当てる。
 * at(x) はその横の位置の値（0 で下限を切る）。4 点に満たなければ null（期間不足）
 */
export function linearFit(ys: number[]): { at: (x: number) => number } | null {
  const n = ys.length
  if (n < 4) return null
  const mx = (n - 1) / 2
  const my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < n; i++) {
    sxy += (i - mx) * (ys[i]! - my)
    sxx += (i - mx) ** 2
  }
  const b = sxx > 0 ? sxy / sxx : 0
  const a = my - b * mx
  return { at: (x: number) => Math.max(0, a + b * x) }
}
/** 直線トレンド試算の材料: 直近 N 回で区切った年の 1 株配当（最大 10 年。0 より大きく続く部分） */
export function trendSeries(divs: Dividend[], asOf: JstDate): number[] {
  return trailingPositive(dpsBlocks(divs, asOf, 10).dps)
}
