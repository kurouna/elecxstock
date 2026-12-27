// 一覧の列（FR-SC3, §6.3 watchlist の「列の選択」）。指標の列は登録表（FR-FD1）から作る。
// watchlist・screener・ranking・portfolio が同じ列の定義を使い、Ctrl+Shift+C で選ぶ・並べ替える。
import { heldFrom } from '@shared/alerts'
import { jstNow } from '@shared/calendar'
import { type ComputeContext, computeValue, heldStats } from '@shared/compute'
import { FIELDS, type FieldDef, KIND_CHOICES, perShare, usable } from '@shared/fields'
import { priceDigits } from '@shared/markets'
import type { Instrument, InstrumentId, MetricsRow } from '@shared/types'
import { app, checklistDialog, ensureMetrics, inst, metric, nameOf, t } from '../stores/app.svelte'
import { chgDigits, cls, date, fmt, money, px, sgn } from './format'
import type { Key } from './i18n'

export interface Cell {
  t: string
  u?: string
  c?: string
}
export interface ListCol {
  id: string
  label: () => string
  w?: number
  /** 左揃え（文字の列） */
  l?: boolean
  /** 並べ替えの値。無い列は並べ替えない */
  sort?: (id: InstrumentId) => number | string | null
  cell: (id: InstrumentId) => Cell
  /** 列の選択で外せない列 */
  fixed?: boolean
  /** CSV に書く値（並べ替えの値で書けない列。権利確定月のように複数の値を持つ列） */
  csv?: (id: InstrumentId) => string
}

/** 保有の合計（保有割合の分母）。保有と、保有の銘柄の終値・業種（遅れて届く）が変わったときだけ作り直す */
let ctxMemo: { key: string; holdings: unknown; ctx: ComputeContext } | null = null
function computeContext(): ComputeContext {
  const today = jstNow().date
  const key =
    today +
    app.holdings
      .map((h) => {
        const id: InstrumentId = `JP:${h.code}`
        const i = inst(id)
        return `${h.code}:${metric(id)?.close ?? ''}:${i?.kind ?? ''}:${i?.sectorJa ?? ''}`
      })
      .join(',')
  if (ctxMemo?.holdings === app.holdings && ctxMemo.key === key) return ctxMemo.ctx
  const holdings = heldFrom(app.holdings)
  // 保有割合の分母は保有のすべての銘柄の終値で出す（画面に出ていない保有の銘柄も。届いたら key が変わって作り直す）
  ensureMetrics([...holdings.keys()])
  const ctx: ComputeContext = { today, ...(holdings.size ? { holdings, held: heldStats(holdings, metric, inst) } : {}) }
  ctxMemo = { key, holdings: app.holdings, ctx }
  return ctx
}

const mv = (id: InstrumentId, col: string) => (metric(id) as unknown as Record<string, number | null> | undefined)?.[col] ?? null

/** digits: 価格の桁（マーケット一覧の行。FR-MB2） */
function fieldCell(f: FieldDef, v: number | null, digits?: number): Cell {
  if (v == null) return { t: '—' }
  switch (f.type) {
    case 'money': {
      // 1 株あたりの金額（価格・EPS・BPS・1株配当）は円、それ以外（時価総額・売買代金・最低投資金額）は万・億・兆
      if (perShare(f)) return f.signed ? { t: sgn(v, digits ?? 0), c: cls(v, digits ?? 0) } : { t: px(v, digits) }
      const m = money(v)
      return { t: m.n, u: m.u }
    }
    case 'percent':
      return f.signed ? { t: sgn(v, f.digits ?? 1, ''), u: '%', c: cls(v, f.digits ?? 1) } : { t: fmt(v, f.digits ?? 2), u: '%' }
    case 'ratio':
      return { t: fmt(v, f.digits ?? 2) }
    default:
      return { t: fmt(v, f.digits ?? 0) }
  }
}

/** 列の幅（指標の種類から） */
const widthOf = (f: FieldDef) => (f.type === 'money' ? 76 : f.type === 'percent' ? 64 : 58)
/** 見出しは短く（指標の登録表の名前を使い、長いものは列用の短い名前） */
const SHORT: Record<string, Key> = {
  'price.close': 'col.close',
  'price.chg': 'col.chg',
  'price.chgPct': 'col.chgPct',
  'income.yield': 'col.yield',
  'liq.turnover20': 'col.turnover',
  'value.per': 'col.per',
  'value.pbr': 'col.pbr',
  'ret.1y': 'col.ret1y',
  'ret.1m': 'col.ret1m',
  'ret.ytd': 'col.ytd',
  'tech.fromHi52': 'col.fromHi52',
}

export const COLUMNS: ListCol[] = [
  { id: 'star', label: () => '', w: 24, l: true, fixed: true, cell: () => ({ t: '' }) },
  { id: 'code', label: () => t('col.code'), w: 52, l: true, fixed: true, sort: (id) => inst(id)?.code ?? id, cell: () => ({ t: '' }) },
  { id: 'name', label: () => t('col.name'), l: true, fixed: true, cell: () => ({ t: '' }) },
  {
    id: 'mkt',
    label: () => t('col.mkt'),
    w: 70,
    l: true,
    sort: (id) => inst(id)?.market ?? '',
    cell: (id) => {
      const i = inst(id)
      return { t: i ? t(`mkt.${i.market}` as Key) : '', c: 'dim' }
    },
  },
  {
    id: 'sector',
    label: () => t('col.sector'),
    w: 110,
    l: true,
    sort: (id) => inst(id)?.sectorJa ?? '',
    cell: (id) => {
      const i = inst(id)
      return { t: (app.settings.lang === 'en' ? i?.sectorEn || i?.sectorJa : i?.sectorJa) || '—', c: 'dim' }
    },
  },
  ...FIELDS.filter((f) => usable(f) && f.source.kind === 'metrics' && f.type !== 'enum').map(
    (f): ListCol => ({
      id: f.id,
      label: () => (SHORT[f.id] ? t(SHORT[f.id]!) : f.label[app.settings.lang]),
      w: widthOf(f),
      sort: (id) => mv(id, (f.source as { column: string }).column),
      cell: (id) =>
        fieldCell(
          f,
          mv(id, (f.source as { column: string }).column),
          // 値幅（前日比の円）は値段の桁にそろえる
          priceDigits(id) ?? (f.signed && perShare(f) ? chgDigits(metric(id)?.close) : undefined),
        ),
    }),
  ),
  // 実行時に計算する指標（予定までの日数・保有）。スクリーナーと同じ関数で数える（src/shared/compute.ts）
  ...FIELDS.filter((f) => usable(f) && f.source.kind === 'compute').map((f): ListCol => {
    const key = (f.source as { key: string }).key
    const value = (id: InstrumentId) => {
      const m = metric(id)
      const i = inst(id)
      return m && i ? computeValue(key, i, m, computeContext()) : null
    }
    return { id: f.id, label: () => f.label[app.settings.lang], w: 72, sort: value, cell: (id) => fieldCell(f, value(id)) }
  }),
  {
    id: 'recordMonths',
    label: () => t('col.recordMonths'),
    w: 72,
    sort: (id) => metric(id)?.recordMonths[0] ?? null,
    cell: (id) => ({ t: metric(id)?.recordMonths.join('・') || '—' }),
    // 並べ替えは先頭の月だけで比べるが、CSV にはすべての月を書く（「3 9」）
    csv: (id) => metric(id)?.recordMonths.join(' ') ?? '',
  },
  {
    id: 'asOf',
    label: () => t('col.asOf'),
    w: 84,
    sort: (id) => metric(id)?.asOf ?? null,
    cell: (id) => ({ t: date(metric(id)?.asOf), c: 'dim' }),
  },
]
export const COLUMN_BY_ID = new Map(COLUMNS.map((c) => [c.id, c]))
// 以前の版で保存した並べ替えのキー（metrics の列名）も引けるようにする
for (const [old, id] of [
  ['close', 'price.close'],
  ['chgPct', 'price.chgPct'],
  ['yieldTrailing', 'income.yield'],
  ['turnover20', 'liq.turnover20'],
] as const)
  COLUMN_BY_ID.set(old, COLUMN_BY_ID.get(id)!)

export const DEFAULT_COLUMNS = {
  watchlist: ['star', 'code', 'name', 'price.close', 'price.chgPct', 'income.yield', 'liq.turnover20'],
  screener: ['star', 'code', 'name', 'mkt', 'price.close', 'income.yield', 'value.per', 'value.pbr', 'liq.turnover20', 'ret.1y'],
  /** マーケット一覧（FR-MB2）。★は列の選択で外せないが、一覧のペインが出さない */
  board: ['code', 'name', 'price.close', 'price.chgPct', 'ret.1m', 'ret.ytd', 'tech.fromHi52', 'asOf'],
  /** 騰落の中の銘柄の一覧（FR-BR4） */
  breadth: ['star', 'code', 'name', 'price.close', 'price.chgPct', 'ret.1m', 'ret.ytd', 'liq.turnover20'],
}

/** ペインの状態などに保存した列の ID から、使える列を並べる（知らない ID は捨て、固定の列は必ず先頭に置く） */
export function resolveColumns(ids: string[] | undefined, fallback: string[]): ListCol[] {
  const want = ids?.length ? ids : fallback
  const fixed = COLUMNS.filter((c) => c.fixed)
  const rest = want.map((id) => COLUMN_BY_ID.get(id)).filter((c): c is ListCol => !!c && !c.fixed)
  return [...fixed, ...rest]
}

/**
 * 銘柄名の横の種別の札（J-REIT・ETF・優先株など。株式には付けない）。区分の列を出していれば、REIT・ETF は区分の列が同じことを
 * 示すので付けない（優先株は区分が「プライム」なので付ける）
 */
export function kindTag(ins: Pick<Instrument, 'kind'> | undefined, cols: ListCol[], lang: 'ja' | 'en'): string | null {
  if (!ins || ins.kind === 'stock' || ins.kind === 'index') return null
  if ((ins.kind === 'reit' || ins.kind === 'etf') && cols.some((c) => c.id === 'mkt')) return null
  return KIND_CHOICES.find((k) => k.value === ins.kind)?.label[lang] ?? null
}
/** 銘柄名の列の最小の幅（px）。狭い一覧でも、コードと銘柄名は読めるように残す */
export const NAME_MIN = 104
/**
 * 一覧の幅に収まる列（FR-V12）。★・コード・銘柄名（固定の列）は必ず残し、銘柄名に NAME_MIN を取ってから、
 * 選んだ列を右から順に外す（左に置いた列ほど大事）。外した列も CSV の書き出し・並べ替えには使う
 */
export function fitColumns(cols: ListCol[], width: number): ListCol[] {
  const need = (cs: ListCol[]) => cs.reduce((s, c) => s + (c.w ?? (c.id === 'name' ? NAME_MIN : 0)), 0)
  const out = [...cols]
  while (need(out) > width) {
    const i = out.findLastIndex((c) => !c.fixed)
    if (i < 0) break
    out.splice(i, 1)
  }
  return out
}

/** 列の選択（Ctrl+Shift+C）。選んだ列の ID を順番どおりに返す */
export async function chooseColumns(current: ListCol[]): Promise<string[] | null> {
  const on = new Set(current.map((c) => c.id))
  const order = [...current.filter((c) => !c.fixed), ...COLUMNS.filter((c) => !c.fixed && !on.has(c.id))]
  const r = await checklistDialog(
    t('cols.title'),
    order.map((c) => ({ id: c.id, label: c.label() || c.id, on: on.has(c.id) })),
    true,
  )
  if (!r) return null
  return [...COLUMNS.filter((c) => c.fixed).map((c) => c.id), ...r.filter((x) => x.on).map((x) => x.id)]
}

export type ColumnSort = { k: string; dir: 1 | -1 }
/** 見出しを押したときの次の並べ替え（FR-W11, FR-H13）。コードと銘柄名は昇順 → 降順 → 解除、ほかの列は降順 → 昇順をくり返す */
export function cycleSort(cur: ColumnSort | undefined, k: string): ColumnSort | undefined {
  const same = cur?.k === k
  if (k !== 'code' && k !== 'name') return { k, dir: same && cur.dir < 0 ? 1 : -1 }
  if (!same) return { k, dir: 1 }
  return cur.dir > 0 ? { k, dir: -1 } : undefined
}
/**
 * ウォッチリストの並べ替えの列（FR-W11）。銘柄名でも並べ替えられる。COLUMNS の銘柄名には sort を足さない
 * （同じ列を使うスクリーナー・マーケット一覧・騰落の並びが変わり、上位 N 件の中身まで変わるため）
 */
const LIST_NAME: ListCol = { ...COLUMN_BY_ID.get('name')!, sort: (id) => nameOf(id) }
export const listSortColumn = (k: string) => (k === 'name' ? LIST_NAME : COLUMN_BY_ID.get(k))
/** ウォッチリストの見出しのクリック・S の次の並べ替え（FR-W11）。解除は自分で決めた並び。並べ替えられない列（★）は解除 */
export const nextColumnSort = (cur: ColumnSort | undefined, k: string) => (listSortColumn(k)?.sort ? cycleSort(cur, k) : undefined)

/** 並べ替え（欠損は最後） */
export function sortIds(ids: InstrumentId[], col: ListCol | undefined, dir: 1 | -1): InstrumentId[] {
  return col?.sort ? sortByKey(ids, col.sort, dir) : ids
}
/** f の値で並べ替えた写し（欠損は向きによらず最後、同じ値は元の順） */
export function sortByKey<T>(items: readonly T[], f: (x: T) => number | string | null, dir: 1 | -1): T[] {
  const key = new Map(items.map((x) => [x, f(x)]))
  return [...items].sort((a, b) => {
    const x = key.get(a)
    const y = key.get(b)
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
}

/** CSV（FR-SC6, W8）。Excel で文字化けしないよう BOM を付ける */
export function toCsv(ids: InstrumentId[], cols: ListCol[], nameOf: (id: InstrumentId) => string): string {
  const use = cols.filter((c) => c.id !== 'star')
  const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
  const head = use.map((c) => esc(c.id === 'code' ? 'code' : c.id === 'name' ? 'name' : c.id))
  const raw = (id: InstrumentId, c: ListCol): string => {
    if (c.id === 'code') return inst(id)?.code ?? id.replace(/^\w+:/, '')
    if (c.id === 'name') return nameOf(id)
    if (c.csv) return c.csv(id)
    const v = c.sort?.(id)
    if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6)
    return v == null ? '' : c.cell(id).t
  }
  return `﻿${[head.join(','), ...ids.map((id) => use.map((c) => esc(raw(id, c))).join(','))].join('\r\n')}\r\n`
}

export type { MetricsRow }
