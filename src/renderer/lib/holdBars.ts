// 銘柄情報の「持った期間ごとの結果」の表（docs/design-value-band.md §3.3）: 棒の横の軸・余白・印の位置・いちばん悪かった月の行。純粋関数
import { HOLD_REF_SPANS, type HoldRow } from '@shared/holdReturns'

/** 3 行で共通の横の軸（年率の比）: 10% 点・90% 点・TOPIX の印と 0 が入る範囲に少し余白を足す */
export function hrAxis(rows: readonly HoldRow[]): { lo: number; hi: number } {
  const xs = rows.flatMap((r) => [r.p10, r.p90, ...(r.topix50 != null ? [r.topix50] : [])])
  const lo = Math.min(0, ...xs)
  const hi = Math.max(0, ...xs)
  const m = Math.max(0.01, (hi - lo) * 0.04)
  return { lo: lo - m, hi: hi + m }
}

/** 棒の左右の余白: 両端に置く文字の幅（3 行のうちいちばん広いもの）+ 8px。測った幅を渡す（固定にすると 3 桁の % がはみ出す） */
export const hrPad = (labelWidths: readonly number[]): number => Math.ceil(Math.max(0, ...labelWidths)) + 8

/** 1 行の棒の位置（px）。width は棒の欄の幅、pad は左右の余白 */
export function hrBar(row: HoldRow, axis: { lo: number; hi: number }, width: number, pad: number) {
  const iw = Math.max(1, width - pad * 2)
  const x = (v: number) => pad + ((v - axis.lo) / (axis.hi - axis.lo)) * iw
  return {
    lo: x(row.p10),
    hi: x(row.p90),
    mid: x(row.p50),
    zero: x(0),
    topix: row.topix50 != null ? x(row.topix50) : null,
  }
}

/** 重ならない期間が少ない行（「参考」） */
export const isRef = (row: HoldRow): boolean => row.spans < HOLD_REF_SPANS

/** いちばん悪かった月の行: 1 年は累計だけ、3・5 年は年率と累計。TOPIX は 3・5 年なら年率に直す */
export function worstLine(row: HoldRow) {
  const years = row.months / 12
  const w = row.worst
  return {
    years,
    start: w.start,
    /** 主に出す値（1 年は累計、それより長ければ年率） */
    main: years > 1 ? w.ann : w.total,
    perYear: years > 1,
    total: years > 1 ? w.total : null,
    topix: w.topix == null ? null : years > 1 ? (1 + w.topix) ** (1 / years) - 1 : w.topix,
  }
}
