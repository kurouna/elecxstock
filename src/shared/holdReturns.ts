// 持った期間ごとの結果（docs/design-value-band.md §3。FR-I12）。純粋な関数: Core が月末の終値と配当を読んで呼ぶ。
// 試算ではなく、過去のどの月に買っても 1・3・5 年持っていたらどうだったかの実績の分布（配当込み・年率・税引前）
import { dropGlitches } from './sim/backtest'
import type { JstDate } from './types'
import { type MonthClose, monthsBetween, shiftMonth } from './yieldPath'

/** 持った期間（か月） */
export const HOLD_MONTHS = [12, 36, 60] as const
/** 行を出す始まりの月の数の下限 */
export const HOLD_MIN_STARTS = 12
/** 重ならない期間がこれより少ない行は「参考」 */
export const HOLD_REF_SPANS = 3

export interface HoldRow {
  months: (typeof HOLD_MONTHS)[number]
  /** 始まりの月の数 */
  n: number
  /** プラスで終えた月の数 */
  win: number
  /** 重ならない期間の数（⌊範囲の月の間隔 ÷ months⌋） */
  spans: number
  /** いちばん後の始まりの月（'YYYY-MM'） */
  last: string
  /** 年率（比。0.081 = 8.1%） */
  p10: number
  p50: number
  p90: number
  /** いちばん悪かった月: 年率と累計、始まりと終わりの月、同じ月に買った TOPIX 連動 ETF の累計（無ければ null） */
  worst: { ann: number; total: number; start: string; end: string; topix: number | null }
  /** 同じ始まりの月の TOPIX 連動 ETF の年率の 50% 点（TOPIX がその行の始まりの月をすべて覆うときだけ。足りなければ null） */
  topix50: number | null
}
export interface HoldReturns {
  /** 月末の範囲（'YYYY-MM'） */
  from: string
  to: string
  rows: HoldRow[]
}

/**
 * 配当込みの月ごとの値（§3.2 の 1〜2）: 誤りの点を除いた月末の終値に、権利落ちの月の配当 ÷ 前の月末の終値の分を戻す
 * （V = V前 × (終値 + 配当) ÷ 終値前）。月が抜けているときの配当は次にある月にまとめる。始まりは月末が divFrom 以後の最初の月、
 * 終わりは today の月より前（今月は途中の値）。始まりの値は 1
 */
export function totalReturnIndex(
  closes: readonly MonthClose[],
  dividends: readonly { date: JstDate; amount: number }[],
  divFrom: JstDate,
  today: JstDate,
): Map<string, number> {
  const cur = today.slice(0, 7)
  const pts = dropGlitches(
    closes.filter((c) => c.c > 0 && c.m < cur),
    1,
  ).pts
  const i0 = pts.findIndex((c) => c.d >= divFrom)
  const out = new Map<string, number>()
  if (i0 < 0) return out
  const byMonth = new Map<string, number>()
  for (const x of dividends) if (x.amount > 0) byMonth.set(x.date.slice(0, 7), (byMonth.get(x.date.slice(0, 7)) ?? 0) + x.amount)
  let v = 1
  out.set(pts[i0]!.m, v)
  for (let k = i0 + 1; k < pts.length; k++) {
    const prev = pts[k - 1]!
    const p = pts[k]!
    // 前の点の次の月から、この点の月までの配当（抜けた月の配当もここで戻す）
    let d = 0
    for (let m = shiftMonth(prev.m, 1); m <= p.m; m = shiftMonth(m, 1)) d += byMonth.get(m) ?? 0
    v *= (p.c + d) / prev.c
    out.set(p.m, v)
  }
  return out
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!
const annualize = (total: number, months: number) => (1 + total) ** (12 / months) - 1

/**
 * 持った期間ごとの結果（§3.2 の 3〜7）: 始まりの月ごとに 'YYYY-MM' で H か月後の月を引き（無ければ数えない）、配当込みの値の比を出す。
 * 始まりの月が HOLD_MIN_STARTS に満たない期間は出さない。どの期間も出なければ null。topix は TOPIX 連動 ETF の配当込みの月ごとの値
 */
export function holdReturns(tr: Map<string, number>, topix: Map<string, number> | null = null): HoldReturns | null {
  const months = [...tr.keys()].sort()
  if (months.length < 2) return null
  const first = months[0]!
  const lastM = months.at(-1)!
  const span = monthsBetween(first, lastM)
  const rows: HoldRow[] = []
  for (const H of HOLD_MONTHS) {
    const anns: number[] = []
    const tAnns: number[] = []
    let win = 0
    let last = first
    let worst: HoldRow['worst'] | null = null
    for (const m of months) {
      const end = shiftMonth(m, H)
      const a = tr.get(m)!
      const b = tr.get(end)
      if (b == null || !(a > 0)) continue
      const total = b / a - 1
      const ann = annualize(total, H)
      anns.push(ann)
      if (total > 0) win++
      last = m
      const t0 = topix?.get(m)
      const t1 = topix?.get(end)
      const tt = t0 != null && t1 != null && t0 > 0 ? t1 / t0 - 1 : null
      if (tt != null) tAnns.push(annualize(tt, H))
      if (!worst || ann < worst.ann) worst = { ann, total, start: m, end, topix: tt }
    }
    if (anns.length < HOLD_MIN_STARTS || !worst) continue
    const s = [...anns].sort((x, y) => x - y)
    const ts = [...tAnns].sort((x, y) => x - y)
    rows.push({
      months: H,
      n: anns.length,
      win,
      spans: Math.floor(span / H),
      last,
      p10: quantile(s, 0.1),
      p50: quantile(s, 0.5),
      p90: quantile(s, 0.9),
      worst,
      // 一部の月だけの真ん中は「同じ始まりの月」にならない（実装のレビュー）
      topix50: ts.length && ts.length === anns.length ? quantile(ts, 0.5) : null,
    })
  }
  return rows.length ? { from: first, to: lastM, rows } : null
}
