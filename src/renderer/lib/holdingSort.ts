// 保有のペインの並べ替え（FR-H13）。口座区分ごとのまとまりは崩さず、その中を並べ替える
import type { Holding } from '@shared/types'
import { type ColumnSort, cycleSort, sortByKey } from './columns'
import type { Key } from './i18n'
import type { Valuation } from './portfolio'

export interface HoldingItem {
  h: Holding
  v: Valuation
}
type SortKey = (r: HoldingItem, nameOf: (h: Holding) => string) => number | string | null
/** 見出し。画面の並びの順 */
export const HOLDING_COLS: { id: string; label: Key; tip?: Key; l?: boolean; sort: SortKey }[] = [
  { id: 'code', label: 'col.code', l: true, sort: (r) => r.h.code },
  { id: 'name', label: 'col.name', l: true, sort: (r, nameOf) => nameOf(r.h) },
  { id: 'qty', label: 'hold.qty', sort: (r) => r.h.quantity },
  { id: 'avg', label: 'hold.avgShort', sort: (r) => r.h.avgCost },
  { id: 'close', label: 'col.close', sort: (r) => r.v.close },
  { id: 'dayPnl', label: 'hold.chgAmt', tip: 'hold.chgAmtTip', sort: (r) => r.v.dayPnl },
  { id: 'chgPct', label: 'hold.chg', sort: (r) => r.v.chgPct },
  { id: 'value', label: 'hold.value', sort: (r) => r.v.value },
  { id: 'pnl', label: 'hold.pnl', sort: (r) => r.v.pnl },
  { id: 'pnlPct', label: 'hold.pnlPct', sort: (r) => r.v.pnlPct },
  // 構成比は評価額 ÷ 合計なので、評価額と同じ順
  { id: 'weight', label: 'hold.weight', sort: (r) => r.v.value },
  { id: 'yoc', label: 'hold.yoc', sort: (r) => r.v.yoc },
]
const BY_ID = new Map(HOLDING_COLS.map((c) => [c.id, c]))

/** 見出しのクリック・S の次の並べ替え。ウォッチリスト（FR-W11）と同じ切り替わり方 */
export const nextHoldingSort = (cur: ColumnSort | undefined, k: string) => (BY_ID.has(k) ? cycleSort(cur, k) : undefined)

/** 1 つの口座区分の保有を並べる。並べ替えていない（知らない列）ときは評価額の大きい順。値の無い行は最後 */
export function sortHoldings<T extends HoldingItem>(rows: T[], sort: ColumnSort | undefined, nameOf: (h: Holding) => string): T[] {
  const c = sort && BY_ID.get(sort.k)
  if (!c) return sortByKey(rows, (r) => r.v.value ?? 0, -1)
  return sortByKey(rows, (r) => c.sort(r, nameOf), sort.dir)
}
