// 配当シミュレータの「評価額の幅」のカード（docs/design-value-band.md §2.4）: 図の座標・見出しの数字・ツールチップ・下落シナリオの行。
// 純粋関数（DivSim.svelte は描くだけ）
import { VALUE_MIN_DRAWS } from '@shared/sim/forecast'
import type { SimFwd } from '@shared/sim/types'
import { niceTicks } from './folio'

/** 見出しの既定の年（十字線が無いとき。min(5, 描いた年数)。0 始まり） */
export const VALUE_DEFAULT_YEAR = 5

/**
 * 図の座標: 横は今（左端。今の評価額の起点）と 1〜shown 年目（年の枠の右端）、縦は 10% 点・元本・90% 点が入る範囲（目盛りは切りのよい値）
 */
export function valChart(fwd: Pick<SimFwd, 'value' | 'value0' | 'amount'>, w: number, h: number) {
  const v = fwd.value
  if (!v || w < 60 || h < 60) return null
  const pad = { l: 8, r: 64, t: 10, b: 18 }
  const n = v.shown
  const iw = Math.max(1, w - pad.l - pad.r)
  const ih = Math.max(1, h - pad.t - pad.b)
  let lo = Math.min(...v.p10, fwd.amount, fwd.value0)
  let hi = Math.max(...v.p90, fwd.amount, fwd.value0)
  if (hi - lo < 1e-9) {
    lo -= Math.abs(lo) * 0.05 + 1
    hi += Math.abs(hi) * 0.05 + 1
  }
  const span = hi - lo
  lo = Math.max(0, lo - span * 0.06)
  hi += span * 0.06
  /** i 年目（0 始まり）の横の位置。-1 は今 */
  const x = (i: number) => pad.l + (iw * (i + 1)) / n
  const y = (val: number) => pad.t + ih * (1 - (val - lo) / (hi - lo))
  const pt = (i: number, val: number) => `${x(i).toFixed(1)},${y(val).toFixed(1)}`
  const start = pt(-1, fwd.value0)
  const top = v.p90.map((val, i) => `L${pt(i, val)}`).join('')
  const bot = v.p10
    .map((val, i) => [val, i] as const)
    .reverse()
    .map(([val, i]) => `L${pt(i, val)}`)
    .join('')
  return {
    pad,
    iw,
    n,
    x,
    y,
    /** 8 割の面（今の点から広がる） */
    area: `M${start}${top}${bot}Z`,
    /** 真ん中の線 */
    mid: `M${start}${v.p50.map((val, i) => `L${pt(i, val)}`).join('')}`,
    base: y(fwd.amount),
    ticks: niceTicks(lo, hi, 4).filter((t) => t >= lo && t <= hi),
    xTicks: Array.from({ length: n }, (_, i) => i),
    /** ポインタの位置からいちばん近い年（0 始まり） */
    indexAt: (px: number) => Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / iw) * n) - 1)),
  }
}

/** 見出しの下の 1 行の年（0 始まり）と、10 年目で打ち切ったか。fcross は年ごとの見込みと共有する十字線（-1 は無し） */
export function valYear(fcross: number, shown: number): { i: number; capped: boolean } {
  if (fcross < 0) return { i: Math.min(VALUE_DEFAULT_YEAR, shown) - 1, capped: false }
  return { i: Math.min(fcross, shown - 1), capped: fcross >= shown }
}

/** 見出しの下の 1 行と、ツールチップの値（i 年目）。うち受け取った配当（真ん中）は年ごとの見込みの累計と同じ（§2.2 の 5） */
export function valRead(fwd: Pick<SimFwd, 'value' | 'amount' | 'years'>, i: number) {
  const v = fwd.value!
  return {
    year: i + 1,
    lo: v.p10[i]!,
    hi: v.p90[i]!,
    /** 下側の元本（保有は今の評価額）に対する比 */
    rel: fwd.amount > 0 ? v.p10[i]! / fwd.amount - 1 : null,
    recv: fwd.years[i]?.cum ?? 0,
    below: v.below[i]!,
  }
}

/** 下落シナリオの元本に戻る年の書き分け: 1 年目も元本を下回らない ／ 無配 ／ N 年目 ／ 試算の期間の中では戻らない */
export type DropBack = { kind: 'above' } | { kind: 'noDiv' } | { kind: 'year'; n: number } | { kind: 'never' }
/** 下落シナリオの行（§2.3）: 1 年目の評価額と今との比・元本に戻る年 */
export function dropRead(fwd: Pick<SimFwd, 'drop' | 'value0' | 'y1'>) {
  const d = fwd.drop
  if (!d) return null
  const back: DropBack =
    d.back === 0 ? { kind: 'above' } : !(fwd.y1 > 0) ? { kind: 'noDiv' } : d.back != null ? { kind: 'year', n: d.back } : { kind: 'never' }
  return {
    year: d.year,
    v1: d.v1,
    rel: fwd.value0 > 0 ? d.v1 / fwd.value0 - 1 : null,
    back,
    src: d.src,
  }
}

/** 評価額の幅を描かないときの文（引ける年が足りない ／ 株価の記録が足りない）と、取り直しの案内に出す古い月次系列の数 */
export function valNote(
  fwd: Pick<SimFwd, 'draws'>,
  stale: number | null | undefined,
): { key: 'sim.val.none' | 'sim.val.noData'; n: number; stale: number } {
  return { key: fwd.draws < VALUE_MIN_DRAWS ? 'sim.val.none' : 'sim.val.noData', n: fwd.draws, stale: stale ?? 0 }
}

/** 評価額の幅のカードで ← → Home End を押したときの十字線（10 年目で止める。最初の ← → は 1 年目から。年ごとの見込みと同じ） */
export function valCross(fcross: number, key: 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End', shown: number, shift = false): number {
  if (key === 'Home') return 0
  if (key === 'End') return shown - 1
  if (fcross < 0) return 0
  const d = (key === 'ArrowLeft' ? -1 : 1) * (shift ? 5 : 1)
  return Math.max(0, Math.min(shown - 1, Math.min(fcross, shown - 1) + d))
}
