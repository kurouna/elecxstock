<script lang="ts" module>
import type { SimResult as R0 } from '@shared/sim/types'

/** ペインごとの最後の結果（最大化・タブの切り替えで作り直されても、入力が同じなら計算し直さない） */
const LAST = new Map<string, { key: string; dv: number; result: R0 }>()
</script>

<script lang="ts">
// 配当シミュレータ（docs/design-simulator.md。FR-SIM1〜SIM9）: 出どころの銘柄群を仮想の銘柄群として、
// 過去（N 年前に買っていたら）とこれから（今買ったら）を Core の sim.run で 1 回に計算して見せる。
// 計算は src/shared/sim/、表示の変換・前提の文・表の列は lib/divsim.ts。このファイルには計算を書かない。
import { SIM_HORIZONS, SIM_METHODS, SIM_YEARS, type SimResult } from '@shared/sim/types'
import type { Condition, InstrumentId } from '@shared/types'
import { onMount, untrack } from 'svelte'
import { fitColumns } from '../../lib/columns'
import {
  basisNotes,
  blockedWhileLoading,
  clearTicks,
  cycle,
  fromLimit,
  fwdSorts,
  indexAt,
  lineScale,
  PAST_SORTS,
  parseAmount,
  pct,
  pillGeom,
  receiptMonths,
  SIM_COMPARES,
  SIM_MIN_LOADING,
  SIM_SECTORS,
  SIM_TAXES,
  type SimTab,
  simColumns,
  simKey,
  simSettingsOf,
  simTargets,
  allowsLive,
  saveScenario,
  scenariosOf,
  parseFrom,
  parseMonthly,
  sensitivity,
  decompSteps,
  goalArgs,
  goalOf,
  fwdChart,
  fwdReadout,
  altApplies,
  showsCards,
  pageSwitchesTab,
  showsLoading,
  growthCell,
  keyApplies,
  rescreenInput,
  rescreenSig,
  sourceOf,
  heldIds,
  noPastHintKey,
  simViewOf,
  sortFwd,
  sortPast,
  sourceStep,
  splitTemplate,
  spreadLabels,
  yen,
} from '../../lib/divsim'
import type { Key } from '../../lib/i18n'
import { runAction } from '../../lib/commands'
import { registerPane } from '../../lib/panes'
import { setMaximized } from '../../lib/paneMax'
import { IS_FREE } from '../../lib/windowSlot'
import { MASK, privacy } from '../../lib/privacy.svelte'
import { localX } from '../../lib/pointer'
import { dropRead, valChart, valCross, valNote, valRead, valYear } from '../../lib/valueBand'
import { SelectionFollow } from '../../lib/selection'
import { liveConditions } from '../../lib/screens'
import {
  app,
  bridge,
  choiceDialog,
  codeOf,
  listName,
  nameOf,
  promptDialog,
  inst,
  screenName,
  t,
  toast,
} from '../../stores/app.svelte'
import { linkSymbol, type PaneNode, patchState, setLinkSymbol } from '../../stores/layout.svelte'
import PaneHeader from '../PaneHeader.svelte'
import SortHead from '../SortHead.svelte'

let { pane }: { pane: PaneNode } = $props()
const S = $derived(pane.state as Record<string, unknown>)
const settings = $derived(simSettingsOf(S))
const view = $derived(simViewOf(S))
const tab = $derived(view.tab)
const lang = $derived(app.settings.lang)
const src = $derived(sourceOf(S.src, IS_FREE))
const psort = $derived((PAST_SORTS as readonly string[]).includes(S.psort as string) ? (S.psort as string) : 'total')
const fsort = $derived(fwdSorts(settings.method).includes(S.fsort as string) ? (S.fsort as string) : 'y1')
const set = (patch: Record<string, unknown>) => patchState(pane, patch)

// ---------------------------------------------------------------- 出どころ（§8）
let screenIds = $state.raw<InstrumentId[] | null>(null)
let tokenScr = 0
let lastSrc = ''
$effect(() => {
  // 指標の変化は取得の完了でまとめて 1 回（dataTick）。ウォッチリスト・保有の条件のスクリーンのため、それらも読む
  void dataTick
  void app.watchlists
  void app.holdings
  if (isOne) {
    // 1 銘柄のときは走らせない。群へ戻したら読み込み中から始める（前の出どころの結果で計算しない）
    lastSrc = ''
    tokenScr++
    return
  }
  let conds: Condition[] | null = null
  if (src === 'live') conds = liveConditions()
  else if (src.startsWith('scr:')) conds = app.screens.find((s) => `scr:${s.id}` === src)?.conditions ?? []
  // 出どころを替えたら、前の出どころの結果のまま計算しない（新しい結果が来るまで読み込み中）。ウォッチリストへ替えたときも覚える
  const step = sourceStep(lastSrc, src)
  lastSrc = step.last
  if (step.reset && step.screen) {
    screenIds = null
    loading = true
  }
  if (!conds) {
    // ウォッチリスト: 走っているスクリーナーの古い結果を受けない
    tokenScr++
    return
  }
  const my = ++tokenScr
  const favs = app.watchlists.find((w) => w.builtin === 'favorites')?.items ?? []
  bridge
    .call('screener.run', {
      conditions: $state.snapshot(conds) as Condition[],
      favorites: favs,
      watchlists: Object.fromEntries(app.watchlists.map((w) => [w.id, w.items])),
    })
    .then((r) => {
      if (my !== tokenScr) return
      for (const row of r.rows) app.metrics.set(row.id, row)
      screenIds = r.ids
    })
    .catch(() => {
      if (my === tokenScr) screenIds = []
    })
})
const isScreen = $derived(src === 'live' || src.startsWith('scr:'))
const isHeld = $derived(src === 'holdings')
const srcIds = $derived<InstrumentId[] | null>(
  isScreen ? screenIds : isHeld ? heldIds(app.holdings) : (app.watchlists.find((w) => w.id === src)?.items ?? []),
)
/** 計算する銘柄（設計 §22）: 1 銘柄（既定）ならリンク色の銘柄、群なら出どころの銘柄 */
const targets = $derived(simTargets(view.scope, pane.link, pane.link ? linkSymbol(pane.link) : undefined, srcIds))
const isOne = $derived(targets.scope === 'one')
const ids = $derived(targets.ids)
/** 推移の線の名前（1 銘柄のときは「この銘柄」） */
const portLabel = $derived(isOne ? t('sim.l.one') : t('sim.l.port'))
const oneId = $derived(isOne ? (ids?.[0] ?? null) : null)
const srcName = $derived.by(() => {
  if (src === 'live') return t('sim.src.live')
  if (src === 'holdings') return t('sim.src.holdings')
  if (src.startsWith('scr:')) {
    const s = app.screens.find((x) => `scr:${x.id}` === src)
    return s ? screenName(s) : t('sim.src.live')
  }
  const w = app.watchlists.find((x) => x.id === src)
  return w ? listName(w) : src
})

// ---------------------------------------------------------------- 取得の完了で 1 回だけ計算し直す（§7.6）
const busy = $derived(app.jobs.some((j) => j.status === 'running' || j.status === 'queued'))
let dataTick = $state(0)
let lastDv = app.dataVersion
let pendingData = false
$effect(() => {
  const dv = app.dataVersion
  const b = busy
  untrack(() => {
    if (dv !== lastDv) {
      lastDv = dv
      pendingData = true
    }
    if (pendingData && !b) {
      pendingData = false
      dataTick++
    }
  })
})

// ---------------------------------------------------------------- 計算（読み込み中を必ず出し、そろってから全部を出す）
const kept = untrack(() => {
  const x = LAST.get(pane.id)
  return x && x.dv === app.dataVersion ? x : undefined
})
let result = $state.raw<SimResult | null>(kept?.result ?? null)
let loading = $state(!kept)
let keptKey = kept?.key ?? ''
/** 前の結果を出した入力のキー（取得の完了だけの計算し直しを見分ける） */
let doneKey = kept?.key ?? ''
/** 計算し終えた回数（E2E が data-runs で待つ） */
let runs = $state(0)
let error = $state<string | null>(null)
let announce = $state('')
let token = 0
let timer: ReturnType<typeof setTimeout> | undefined
let lastIdsKey = ''
/** 保有を出どころにしている（群のとき） */
const useHeld = $derived(isHeld && !isOne)
const holdSig = $derived(useHeld ? app.holdings.map((h) => `${h.code}:${h.account}:${h.quantity}`).join(',') : '')
/** 当時の条件で選び直す（H。スクリーナー・保存スクリーンの出どころで、群のときだけ） */
const useRescreen = $derived(S.rescreen === true && isScreen && !isOne)
/** 選び直しの入力（条件・★・ウォッチリスト）。中身が変わったら計算し直す */
const rescreenIn = $derived(
  useRescreen
    ? rescreenInput(
        $state.snapshot(src === 'live' ? liveConditions() : (app.screens.find((s) => `scr:${s.id}` === src)?.conditions ?? [])) as Condition[],
        $state.snapshot(app.watchlists) as { id: string; builtin?: string; items: InstrumentId[] }[],
      )
    : null,
)
const rsSig = $derived(rescreenSig(rescreenIn))
const keyOf = (xs: InstrumentId[], st: typeof settings) => `${simKey(xs, st)}|${holdSig}|${rsSig}`
const runKey = $derived(ids ? `${keyOf(ids, settings)}|${dataTick}` : null)
$effect(() => {
  const k = runKey
  if (k == null) return
  untrack(() => {
    const want = ids!
    const st = settings
    clearTimeout(timer)
    // 作り直された（最大化・タブの切り替え）だけなら計算し直さない
    if (keyOf(want, st) === keptKey) {
      keptKey = ''
      lastIdsKey = want.join(',')
      return
    }
    keptKey = ''
    const key = keyOf(want, st)
    if (!want.length) {
      token++
      // 作り直されたときに前の群の結果を出さない
      LAST.delete(pane.id)
      result = null
      error = null
      loading = false
      return
    }
    // 取得の完了だけで計算し直すときは、前の結果を出したまま差し替える（読み込み中を出さない。FR-SIM7）
    const quiet = !showsLoading({ prev: doneKey, next: key, hasResult: result != null && !loading })
    if (!quiet) loading = true
    // 出どころの結果の変化は 300ms 間引く（スクリーナーを続けて変えたとき）。設定の変更はすぐ
    const idsKey = want.join(',')
    const wait = idsKey !== lastIdsKey ? 300 : 0
    lastIdsKey = idsKey
    // 計算中の古い要求の結果は、入力が変わった時点で捨てる
    const my = ++token
    const held = useHeld
    // 選び直しの入力もキーを作った時点のものを送る（間引きの間に変わっても、キーと中身をずらさない）
    const rs = rescreenIn
    timer = setTimeout(() => void run(want, st, key, my, held, quiet, rs), wait)
  })
})
async function run(ids: InstrumentId[], st: typeof settings, key: string, my = ++token, held = useHeld, quiet = false, rs = rescreenIn) {
  const t0 = performance.now()
  announce = ''
  try {
    const r = await bridge.call('sim.run', {
      ids: [...ids],
      settings: { ...st },
      ...(held ? { held: true } : {}),
      ...(rs ? { rescreen: rs } : {}),
    })
    const rest = quiet ? 0 : SIM_MIN_LOADING - (performance.now() - t0)
    if (rest > 0) await new Promise((ok) => setTimeout(ok, rest))
    if (my !== token) return
    result = r
    doneKey = key
    runs++
    LAST.set(pane.id, { key, dv: app.dataVersion, result: r })
    error = null
    // 取得の後の差し替えでは、選んでいる月・年（十字線）を保つ
    if (!quiet) {
      cross = -1
      fcross = -1
      msel = -1
    }
    announce = t('sim.done')
  } catch (e) {
    if (my !== token) return
    const x = e as { message?: string; code?: string }
    error = x?.message || x?.code || String(e)
    result = null
    LAST.delete(pane.id)
  } finally {
    if (my === token) loading = false
  }
}
function retry() {
  if (ids?.length) {
    loading = true
    void run(ids, settings, keyOf(ids, settings))
  }
}
onMount(() => () => clearTimeout(timer))

// ---------------------------------------------------------------- 表示
const past = $derived(result?.past ?? null)
const fwd = $derived(result?.fwd ?? null)
// 後知恵は選び方の問題なので、1 銘柄でも出す
const notes = $derived(result ? basisNotes(result, tab, isScreen || isOne, lang) : [])
const warnCount = $derived(notes.filter((n) => n.warn).length)
const nameFor = (id: InstrumentId) => nameOf(id)
const sectorOf = (id: InstrumentId) => {
  const i = inst(id)
  if (!i) return ''
  if (i.kind === 'reit' || i.market === 'R') return 'REIT'
  return (lang === 'en' ? i.sectorEn : i.sectorJa) || ''
}
/** 保有のときのプライバシーモード（保有の株数から出る金額を隠す。FR-H12） */
const hide = $derived(privacy.on && !!result?.fwd.held)
const money = (v: number) => (hide ? MASK : yen(v, lang))
const cols = $derived(result ? simColumns(result, tab, { lang, label: (k) => t(k), name: nameFor, code: (id) => codeOf(id), sector: (id) => sectorOf(id), ...(hide && tab === 'fwd' ? { mask: MASK } : {}) }) : [])
let tableW = $state(800)
const shownCols = $derived(fitColumns(cols, tableW))
const rows = $derived<InstrumentId[]>(
  !result
    ? []
    : tab === 'past'
      ? sortPast(result.past?.rows ?? [], psort).map((r) => r.id)
      : sortFwd(result.fwd.rows, fsort).map((r) => r.id),
)
const staleOf = $derived(new Map((result?.stale ?? []).map((s) => [s.id, s.d])))
const CARDS: Record<SimTab, string[]> = { past: ['hero', 'hist', 'years', 'wf', 'luck', 'basis', 'table'], fwd: ['hero', 'fy', 'val', 'cal', 'sens', 'basis', 'table'] }
let card = $state<string | null>(null)
let row = $state(0)
let cross = $state(-1)
let fcross = $state(-1)
let msel = $state(-1)
let body = $state<HTMLDivElement>()

/** 表の選択は行の位置ではなく銘柄で持つ（計算し直して並びが変わっても、選んだ銘柄から動かない） */
const follow = new SelectionFollow<InstrumentId>()
$effect(() => {
  const r = follow.sync(rows, row)
  if (r.sel !== row) row = r.sel
})
function setTab(x: SimTab) {
  if (x === tab) return
  set({ tab: x })
  card = null
  row = 0
  follow.reset()
}
function scrollCard(c: string) {
  queueMicrotask(() => body?.querySelector(`[data-card="${c}"]`)?.scrollIntoView({ block: 'nearest' }))
}
function selectCard(c: string | null) {
  card = c
  if (c) scrollCard(c)
}
/**
 * 選んだ銘柄を同じリンク色のペインへ送る。reveal（Enter）は、このペインを最大化していたら戻してから送る
 * （最大化したペインがチャート・銘柄情報を覆って、送っても見えないため。FR-L3）。↑↓ で行を動かすだけでは戻さない
 */
function send(i = row, reveal = false) {
  const id = rows[i]
  if (!id) return
  if (reveal && app.maximized === pane.id) setMaximized(null)
  setLinkSymbol(pane.link, id)
}
function scrollRow() {
  queueMicrotask(() => body?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' }))
}
async function pickSource() {
  const items = [
    ...(allowsLive(IS_FREE) ? [{ id: 'live', label: t('sim.src.live') }] : []),
    { id: 'holdings', label: t('sim.src.holdings'), hint: t('sim.items', { n: heldIds(app.holdings).length }) },
    ...app.screens.map((s) => ({ id: `scr:${s.id}`, label: screenName(s), hint: t('sim.src.screen') })),
    ...app.watchlists.map((w) => ({ id: w.id, label: listName(w), hint: t('sim.src.list') })),
  ]
  const c = await choiceDialog(t('sim.src.title'), items)
  if (c) set({ src: c })
}
/** 基準日を日付で打つ（Alt+5。空にすると N 年前に戻す） */
async function pickFrom() {
  const v = await promptDialog(t('sim.fromTitle'), settings.from ?? '')
  if (v == null) return
  if (!v.trim()) return set({ from: null })
  const d = parseFrom(v, fromLimit(result?.asOf))
  if (d == null) toast(t('sim.fromBad'), undefined, 3000, 'error')
  else set({ from: d })
}
/** 積立の額（月・万円。D。0 で止める） */
async function pickMonthly() {
  const v = await promptDialog(t('sim.dcaTitle'), String(settings.monthly / 10_000))
  if (v == null) return
  const m = parseMonthly(v)
  if (m == null) toast(t('sim.dcaBad'), undefined, 3000, 'error')
  else set({ monthly: m })
}
/** シナリオ（K）: 今の設定を名前で保存・読み込む・消す（ペインの状態に持つ） */
async function pickScenario() {
  const list = scenariosOf(S)
  const items = [
    { id: 'save', label: t('sim.sc.save') },
    ...list.map((x) => ({ id: `load:${x.name}`, label: x.name, hint: t('sim.sc.load') })),
    ...list.map((x) => ({ id: `del:${x.name}`, label: t('sim.sc.del', { name: x.name }) })),
  ]
  const c = await choiceDialog(t('sim.sc.title'), items)
  if (!c) return
  if (c === 'save') {
    const name = (await promptDialog(t('sim.sc.name'), ''))?.trim().slice(0, 40)
    if (!name) return
    set({ scenarios: saveScenario(list, name, S) })
    toast(t('sim.sc.saved', { name }))
  } else if (c.startsWith('load:')) {
    const x = list.find((y) => y.name === c.slice(5))
    if (x) set({ ...x.state })
  } else if (c.startsWith('del:')) set({ scenarios: list.filter((y) => y.name !== c.slice(4)) })
}
async function pickAmount() {
  const v = await promptDialog(t('sim.amountTitle'), String(settings.amount / 10_000))
  if (v == null) return
  const yenV = parseAmount(v)
  if (yenV == null) toast(t('sim.amountBad'), undefined, 3000, 'error')
  else set({ amount: yenV })
}
const steps = {
  years: (d = 1) => set({ years: settings.from ? settings.years : cycle(SIM_YEARS, settings.years, d), from: null }),
  weight: () => set({ weight: settings.weight === 'equal' ? 'yield' : 'equal' }),
  horizon: (d = 1) => set({ horizon: cycle(SIM_HORIZONS, settings.horizon, d) }),
  div: () => set({ reinvest: !settings.reinvest }),
  tax: () => set({ tax: cycle(SIM_TAXES, settings.tax) }),
  cmp: () => set({ cmp: cycle(SIM_COMPARES, view.cmp) }),
  sector: () => set({ sector: cycle(SIM_SECTORS, settings.sector) }),
  pct: () => set({ pct: !view.pct }),
  receipt: () => set({ receipt: !view.receipt }),
  method: () => set({ method: cycle(SIM_METHODS, settings.method) }),
  scope: () => {
    if (!pane.link) return
    set({ scope: view.scope === 'one' ? 'group' : 'one' })
    card = null
    row = 0
  },
  sort: () => {
    if (tab === 'past') set({ psort: cycle(PAST_SORTS, psort as (typeof PAST_SORTS)[number]) })
    else set({ fsort: cycle(fwdSorts(settings.method), fsort) })
    // 並べ替えは先頭から選び直す（表を選んでいれば、先頭の行まで戻す）
    row = 0
    follow.reset()
    scrollRow()
  },
}

/** 文の形の設定の帯の語（押すかキーで次の値。§7.1） */
const tokens = $derived.by(
  (): Record<string, { label: string; key: string; run?: () => void }> => ({
    years: {
      label: settings.from ? t('sim.fromTok', { d: settings.from }) : t('sim.yearsAgo', { n: settings.years }),
      key: 'Alt+1〜4 · Alt+5',
      run: () => steps.years(),
    },
    w: { label: t(`sim.w.${settings.weight}` as Key), key: 'W', run: steps.weight },
    rs: { label: t(useRescreen ? 'sim.rs.on' : 'sim.rs.off'), key: 'H', run: () => isScreen && !isOne && set({ rescreen: !useRescreen }) },
    dca: { label: settings.monthly > 0 ? t('sim.dcaOn', { v: yen(settings.monthly, lang) }) : t('sim.dcaOff'), key: 'D', run: () => void pickMonthly() },
    amount: { label: t('sim.amountTok', { v: yen(settings.amount, lang) }), key: 'A', run: () => void pickAmount() },
    n: { label: t('sim.items', { n: srcIds?.length ?? 0 }), key: 'L', run: () => void pickSource() },
    // 1 銘柄の名前は押せない（すぐ左の「1 銘柄 ｜ 群」で切り替える。押して群に替わると驚くため）
    one: { label: oneId ? `${codeOf(oneId)} ${nameOf(oneId)}` : '—', key: 'O' },
    held: { label: `${money(fwd?.amount ?? 0)} · ${t('sim.items', { n: fwd?.rows.length ?? 0 })}`, key: 'L', run: () => void pickSource() },
    div: { label: t(settings.reinvest ? 'sim.div.reinv' : 'sim.div.recv'), key: 'R', run: steps.div },
    tax: { label: t(`sim.tax.${settings.tax}` as Key), key: 'X', run: steps.tax },
    cmp: { label: t(`sim.cmp.${view.cmp}` as Key), key: 'B', run: steps.cmp },
    sector: { label: t(`sim.sec.${settings.sector}` as Key), key: 'G', run: steps.sector },
    h: { label: t('sim.horizon', { n: settings.horizon }), key: 'Alt+1〜4', run: () => steps.horizon() },
    m: { label: t(`sim.m.${settings.method}` as Key), key: 'M', run: () => steps.method() },
  }),
)

// ---------------------------------------------------------------- 図
let hw = $state(0)
let hh = $state(0)
const showEtf = $derived(view.cmp === 'both' || view.cmp === 'etf')
const showPeer = $derived(view.cmp === 'both' || view.cmp === 'peer')
const hs = $derived.by(() => {
  if (!past) return null
  const pp = past.principalPath
  const conv = (xs: number[] | null) => (xs ? (view.pct ? xs.map((v, k) => (pp[k]! > 0 ? v / pp[k]! - 1 : 0)) : xs) : null)
  return {
    port: conv(past.port)!,
    value: conv(past.value)!,
    etf: showEtf ? conv(past.etf) : null,
    peer: showPeer ? conv(past.peer) : null,
    base: view.pct ? pp.map(() => 0) : pp,
  }
})
const hsc = $derived(hs && hw > 40 && hh > 40 ? lineScale([hs.port, hs.value, hs.etf, hs.peer, hs.base], hw, hh) : null)
const fmtV = (v: number) => (view.pct ? pct(v) : yen(v, lang))
const ends = $derived.by(() => {
  if (!hs || !hsc) return []
  const xs: { y: number; label: string; v: number; cls: string }[] = [
    { y: hsc.y(hs.port.at(-1)!), label: portLabel, v: hs.port.at(-1)!, cls: 'port' },
  ]
  if (hs.etf) xs.push({ y: hsc.y(hs.etf.at(-1)!), label: t('sim.l.etf'), v: hs.etf.at(-1)!, cls: 'etf' })
  if (hs.peer) xs.push({ y: hsc.y(hs.peer.at(-1)!), label: t('sim.l.peer'), v: hs.peer.at(-1)!, cls: 'peer' })
  const ys = spreadLabels(
    xs.map((x) => x.y),
    25,
    hsc.pad.t + 8,
    hsc.pad.t + hsc.ih - 14,
  )
  return xs.map((x, i) => ({ ...x, ly: ys[i]! }))
})
/** 右端の目盛りの値を書く目盛り（終点の札に重なるものは書かない。線は引く） */
const tickText = $derived(hsc ? new Set(clearTicks(hsc.ticks, hsc.y, ends.map((e) => e.ly))) : new Set<number>())
function histMove(e: MouseEvent) {
  if (!hsc) return
  card = 'hist'
  cross = indexAt(localX(e.clientX, (e.currentTarget as HTMLElement).getBoundingClientRect(), hw), hsc)
}
const bandPath = $derived(
  hs && hsc
    ? `${hsc.path(hs.port)}${[...hs.value]
        .reverse()
        .map((v, i) => `L${hsc.x(hs.value.length - 1 - i).toFixed(1)},${hsc.y(v).toFixed(1)}`)
        .join('')}Z`
    : '',
)
const tot = $derived(past ? Math.max(past.hero.invested, past.hero.invested + past.hero.gain) + Math.max(0, past.hero.received) : 1)
const ci = $derived(past && cross >= 0 ? Math.min(cross, past.dates.length - 1) : -1)

let yw = $state(0)
let yh = $state(0)
const ymax = $derived(past ? Math.max(1, ...past.years.map((y) => y.received)) : 1)

let fw = $state(0)
let fh = $state(0)
/** 年ごとの見込み: 累計を 1 つの軸で（lib/divsim.ts の fwdChart） */
const fyGeom = $derived(fwd && fw >= 60 && fh >= 60 ? fwdChart(fwd.years, fwd.amount, fw, fh, fwd.band) : null)
function fyMove(e: MouseEvent) {
  if (!fyGeom) return
  card = 'fy'
  fcross = fyGeom.indexAt(localX(e.clientX, (e.currentTarget as HTMLElement).getBoundingClientRect(), fw))
}
const fci = $derived(fwd && fcross >= 0 ? Math.min(fcross, fwd.years.length - 1) : -1)
const fyRead = $derived(fwd && fci >= 0 ? fwdReadout(fwd.years, fci, fwd.amount, fwd.band) : null)

// 評価額の幅（docs/design-value-band.md §2.4）: 十字線は年ごとの見込みと年の番号で共有する（fcross）。10 年目で打ち切る
let vw = $state(0)
let vh = $state(0)
const vGeom = $derived(fwd?.value ? valChart(fwd, vw, vh) : null)
const vYear = $derived(fwd?.value ? valYear(fcross, fwd.value.shown) : null)
const vHead = $derived(fwd?.value && vYear ? valRead(fwd, vYear.i) : null)
/** 図の十字線の年（11 年目より後を指しているときは描かない） */
const vci = $derived(fwd?.value && fcross >= 0 && fcross < fwd.value.shown ? fcross : -1)
const vRead = $derived(fwd?.value && vci >= 0 ? valRead(fwd, vci) : null)
const dRead = $derived(fwd ? dropRead(fwd) : null)
const vNote = $derived(fwd ? valNote(fwd, app.status?.monthlyStale) : null)
function valMove(e: MouseEvent) {
  if (!vGeom) return
  card = 'val'
  fcross = vGeom.indexAt(localX(e.clientX, (e.currentTarget as HTMLElement).getBoundingClientRect(), vw))
}

/** 減配の感応度（群のときだけ） */
const sens = $derived(fwd && !isOne ? sensitivity(fwd.rows) : [])
/** 目標の配当（設定の「配当の目標」。ポートフォリオと同じ値） */
const goal = $derived(fwd ? goalOf(app.settings.divGoal, fwd.y1, fwd.amount) : null)
const monthTotals = $derived(fwd ? (view.receipt ? receiptMonths(fwd.months) : fwd.months) : [])
const monthBy = $derived(
  fwd ? fwd.rows.filter((r) => r.y1 > 0).map((r) => ({ id: r.id, ms: view.receipt ? receiptMonths(r.months) : r.months })) : [],
)
const mmax = $derived(Math.max(1, ...monthTotals))
const monthLabel = (m: number) =>
  lang === 'ja' ? t('sim.month', { m: m + 1 }) : new Date(Date.UTC(2020, m, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
const monthPeople = $derived(msel >= 0 ? monthBy.filter((x) => (x.ms[msel] ?? 0) > 0).sort((a, b) => b.ms[msel]! - a.ms[msel]!) : [])
const nzMonths = $derived(monthTotals.filter((v) => v > 0).length)

// ---------------------------------------------------------------- キー（§9）
/** カード・表が出ているか（過去が 0 件の案内だけの画面では、見えないカード・行へ動かさない） */
const cardsShown = $derived(showsCards({ loading, hasResult: !!result, tab, hasPast: !!past }))
function key(e: KeyboardEvent): boolean {
  const c = e.code
  const k = e.key
  if (c === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (!cardsShown) return true
    // 1 銘柄: 表と感応度（1 銘柄では意味が無い）は無い
    const cs = isOne ? CARDS[tab].filter((x) => !['table', 'sens', 'wf', 'luck'].includes(x)) : CARDS[tab]
    const i = card ? cs.indexOf(card) : -1
    selectCard(cs[(i + (e.shiftKey ? -1 : 1) + cs.length + (i < 0 && e.shiftKey ? 1 : 0)) % cs.length]!)
    return true
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && c === 'Digit5') {
    if (!altApplies(c, tab)) return false
    void pickFrom()
    return true
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-4]$/.test(c)) {
    const i = Number(c.slice(5)) - 1
    if (tab === 'past' && SIM_YEARS[i]) set({ years: SIM_YEARS[i], from: null })
    else if (tab === 'fwd' && SIM_HORIZONS[i]) set({ horizon: SIM_HORIZONS[i] })
    return true
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return false
  if (k === 'Enter' && error) {
    retry()
    return true
  }
  // 読み込み中・結果が無いときは、画面に出ていないカード・行を動かさない（設定のキーは受ける）
  if (!cardsShown && blockedWhileLoading(c)) return true
  const n = rows.length
  const page = Math.max(1, Math.floor((body?.clientHeight ?? 400) / 48))
  if (pageSwitchesTab(k, card, cardsShown)) {
    setTab(k === 'PageUp' ? 'past' : 'fwd')
    return true
  }
  const mv = ({ ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page } as Record<string, number>)[k]
  if (mv && !e.shiftKey && result && !isOne) {
    card = 'table'
    row = Math.max(0, Math.min(n - 1, row + mv))
    send()
    scrollRow()
    return true
  }
  if ((k === 'Home' || k === 'End') && result) {
    if (card === 'hist' && past) cross = k === 'Home' ? 0 : past.dates.length - 1
    else if (card === 'fy' && fwd) fcross = k === 'Home' ? 0 : fwd.years.length - 1
    else if (card === 'val' && fwd?.value) fcross = valCross(fcross, k, fwd.value.shown)
    else if (!isOne) {
      card = 'table'
      row = k === 'Home' ? 0 : Math.max(0, n - 1)
      send()
      scrollRow()
    }
    return true
  }
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    const d = k === 'ArrowLeft' ? -1 : 1
    if (card === 'hist' && past) {
      const m = past.dates.length
      cross = cross < 0 ? m - 1 : Math.max(0, Math.min(m - 1, cross + d * (e.shiftKey ? 12 : 1)))
      return true
    }
    if (card === 'fy' && fwd) {
      const m = fwd.years.length
      fcross = fcross < 0 ? 0 : Math.max(0, Math.min(m - 1, fcross + d * (e.shiftKey ? 5 : 1)))
      return true
    }
    if (card === 'val' && fwd?.value) {
      fcross = valCross(fcross, k, fwd.value.shown, e.shiftKey)
      return true
    }
    if (card === 'cal' && fwd) {
      msel = msel < 0 ? 0 : (msel + d + 12) % 12
      return true
    }
    return false
  }
  if (k === 'Enter') {
    if (error) {
      retry()
      return true
    }
    if (isOne || !rows[row]) return false
    send(row, true)
    return true
  }
  if (k === 'Escape') {
    if (cross >= 0 || fcross >= 0 || msel >= 0) {
      cross = -1
      fcross = -1
      msel = -1
    } else if (card) card = null
    else return false
    return true
  }
  const act: Record<string, () => void> = {
    KeyN: () => selectCard('basis'),
    KeyL: () => (isOne ? undefined : void pickSource()),
    KeyA: () => void pickAmount(),
    KeyR: steps.div,
    KeyX: steps.tax,
    KeyB: steps.cmp,
    KeyG: steps.sector,
    KeyP: steps.pct,
    KeyV: steps.receipt,
    KeyM: steps.method,
    KeyS: () => (isOne ? undefined : steps.sort()),
    KeyW: steps.weight,
    KeyK: () => void pickScenario(),
    KeyH: () => (isScreen && !isOne ? set({ rescreen: !useRescreen }) : toast(t('sim.rsNa'), undefined, 3000)),
    KeyD: () => void pickMonthly(),
    KeyO: steps.scope,
  }
  const f = !e.shiftKey ? act[c] : undefined
  if (!f) return false
  // 今のタブに効かない設定のキーは受けない（計算し直しても画面が変わらないため）
  if (!keyApplies(c, tab, useHeld, isOne)) return true
  f()
  return true
}
onMount(() =>
  registerPane(pane.id, {
    key,
    // 銘柄ジャンプ・コマンドバーでこのペインに銘柄を送ったら、1 銘柄に切り替えてその銘柄を計算する（群のまま群の計算を続けない）。
    // リンク色の銘柄も同じく替わる（チャート・銘柄情報も同じ銘柄）。ほかのペインで行を動かしただけでは切り替えない
    receive: (id) => {
      if (!pane.link) return false
      if (view.scope !== 'one') {
        set({ scope: 'one' })
        card = null
        row = 0
      }
      setLinkSymbol(pane.link, id)
      return true
    },
    current: () => (isOne ? oneId : (rows[row] ?? null)),
    selected: () => (isOne ? (oneId ? [oneId] : []) : rows[row] ? [rows[row]!] : []),
    columns: () => (result && !isOne ? { ids: rows, cols, name: `${t('widget.divsim')} ${t(`sim.tab.${tab}` as Key)}` } : null),
  }),
)
</script>

<!-- 文の形の設定の帯の 1 語: 押せる語はボタン、押せない語（1 銘柄の名前）は強調だけ -->
{#snippet word(p: string | { k: string })}
  {#if typeof p === 'string'}{p}{:else if tokens[p.k]?.run}<button type="button" class="tok" title={`${tokens[p.k]!.label} (${tokens[p.k]!.key})`} onclick={tokens[p.k]!.run}>{tokens[p.k]!.label}</button>{:else if tokens[p.k]}<b class="oneName" title={`${tokens[p.k]!.label} (${tokens[p.k]!.key})`}>{tokens[p.k]!.label}</b>{/if}
{/snippet}

<PaneHeader {pane} collapse={600}>
  <span class="virtual" title={t('sim.virtualHint')}>{t('sim.virtual')}</span>
  {#if isOne}
    <span class="badge plain">{t('sim.scope.one')}</span>
    <span class="src" data-testid="sim-one" title={oneId ? `${codeOf(oneId)} ${nameOf(oneId)}` : ''}>{oneId ? `${codeOf(oneId)} ${nameOf(oneId)}` : '—'}</span>
  {:else}
    <span class="src" title={srcName}>{srcName} · {t('sim.items', { n: srcIds?.length ?? 0 })}</span>
  {/if}
  {#if result}
    <button type="button" class={['badge', { warn: warnCount > 0 }]} title={t('sim.badgeHint')} onclick={() => selectCard('basis')}>
      {warnCount ? '⚠ ' : ''}{t('sim.badge', { n: warnCount || notes.length })}
    </button>
    {#if (result.excluded.length || result.total > result.ids.length) && tab === 'past'}<span class="badge plain">{t('sim.excludedBadge', { n: result.excluded.length + result.total - result.ids.length })}</span>{/if}
    <span class="asof num">{t('sim.asOf', { d: result.asOf })}</span>
  {/if}
</PaneHeader>
<div class="sub">
  <span class="nav" role="tablist">
    <button type="button" role="tab" aria-selected={tab === 'past'} class={{ on: tab === 'past' }} onclick={() => setTab('past')}>{t('sim.tab.past')} <kbd>PgUp</kbd></button>
    <button type="button" role="tab" aria-selected={tab === 'fwd'} class={{ on: tab === 'fwd' }} onclick={() => setTab('fwd')}>{t('sim.tab.fwd')} <kbd>PgDn</kbd></button>
  </span>
  <div class="cfg">
    {#if pane.link}
      <span class="scope" role="radiogroup" aria-label={t('sim.scope.label')} title={`${t('sim.scope.label')} (O)`}>
        <button type="button" role="radio" aria-checked={isOne} class={{ on: isOne }} onclick={() => isOne || steps.scope()}>{t('sim.scope.one')}</button>
        <button type="button" role="radio" aria-checked={!isOne} class={{ on: !isOne }} onclick={() => isOne && steps.scope()}>{t('sim.scope.group')}</button>
      </span>
    {/if}
    <span class="sent">
      {#each splitTemplate(t(tab === 'past' ? (isOne ? 'sim.s.pastOne' : 'sim.s.past') : isOne ? 'sim.s.fwdOne' : useHeld ? 'sim.s.fwdHeld' : 'sim.s.fwd')) as p, i (i)}
        {@render word(p)}
      {/each}
    </span>
    {#if tab === 'past'}
      <span class="sent dim">
        {#each splitTemplate(t('sim.s.cmp')) as p, i (i)}
          {@render word(p)}
        {/each}
        {#if isScreen && !isOne}{#each splitTemplate(t('sim.s.rs')) as p, i (i)}{@render word(p)}{/each}{/if}
      </span>
    {/if}
    <button type="button" class="tok" title={`${t('sim.sc.title')} (K)`} onclick={() => void pickScenario()}>{t('sim.sc.title')}…</button>
  </div>
</div>
<div class={['body', { calc: loading }]} bind:this={body} data-runs={runs}>
  <div class="sr" role="status" aria-live="polite">{loading ? t('sim.loading') : announce}</div>
  {#if loading}
    <div class="loader">
      <div class="box" data-testid="sim-loading">
        <div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="ttl">{t('sim.loading')}</div>
        <div class="what">{t('sim.loadingWhat', { n: Math.min(ids?.length ?? 0, 200), y: settings.years, h: settings.horizon })}</div>
        <div class="track"><span></span></div>
      </div>
    </div>
  {:else if error}
    <div class="state">
      <div>{t('sim.error', { msg: error })}</div>
      <button type="button" class="btn" onclick={retry}>{t('sim.retry')} <kbd>Enter</kbd></button>
    </div>
  {:else if !result}
    <div class="state">
      <div class="ttl">{t(isOne ? 'sim.emptyOne' : 'sim.empty')}</div>
      <div class="dim">{t(isOne ? 'sim.emptyOneHint' : 'sim.emptyHint')}</div>
    </div>
  {:else if tab === 'past' && !past}
    <div class="state">
      <div class="ttl">{t('sim.noPast', { d: result.base })}</div>
      <div class="dim">{t(noPastHintKey(result.fwd.rows.length), { n: result.fwd.rows.length })}</div>
      <ul class="exl">
        {#each result.excluded.slice(0, 8) as x (x.id)}<li>{codeOf(x.id)} {nameOf(x.id)}: {t(`sim.why.${x.reason}` as Key)}</li>{/each}
      </ul>
    </div>
  {:else}
    <div class={[`grid ${tab}`, { one: isOne }]} data-testid={`sim-${tab}`}>
      {#if tab === 'past' && past && hs}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <section class={['card c-hero', { sel: card === 'hero' }]} data-card="hero" role="group" aria-label={t('sim.h.now')} aria-current={card === 'hero'} onmousedown={() => (card = 'hero')}>
          <h3>{settings.from ? t('sim.h.titleFrom', { d: past.base, a: yen(past.principal, lang) }) : t('sim.h.title', { y: settings.years, a: yen(past.principal, lang) })}{#if settings.monthly > 0}{t('sim.h.titleDca', { m: yen(settings.monthly, lang) })}{/if} <span class="dim">→ {t('sim.h.now')}</span></h3>
          <div class="big num" data-testid="sim-wealth">{yen(past.hero.wealth, lang)}<span class="unit">{lang === 'ja' ? '円' : ''}</span>
            <span class={`chg ${past.hero.totalPct >= 0 ? 'up' : 'down'}`}>{pct(past.hero.totalPct)}</span>
          </div>
          <div class="sentence">
            {t('sim.h.sentence', { g: yen(past.hero.gain, lang, true), d: yen(past.hero.received, lang, true), r: pct(past.hero.annual) })}
          </div>
          <div class="stack" aria-hidden="true">
            <span class="principal" style:width={`${(Math.min(past.hero.invested, past.hero.invested + past.hero.gain) / tot) * 100}%`}></span>
            {#if past.hero.gain > 0}<span class="cap" style:width={`${(past.hero.gain / tot) * 100}%`}></span>{/if}
            <span class="inc" style:width={`${(past.hero.received / tot) * 100}%`}></span>
            <i class="mark" style:left={`${(past.hero.invested / tot) * 100}%`}></i>
          </div>
          <div class="legend"><span class="sw cap"></span>{t('sim.h.capital')} {yen(past.hero.gain, lang, true)}<span class="sw inc"></span>{t('sim.h.income')} {yen(past.hero.received, lang, true)}</div>
          <dl class="kpi">
            {#if settings.monthly > 0}<div><dt>{t('sim.h.invested')}</dt><dd class="num">{yen(past.hero.invested, lang)}</dd></div>{/if}
            <div><dt>{t('sim.h.total')}</dt><dd class="num">{pct(past.hero.totalPct)}</dd></div>
            <div><dt>{t('sim.h.annual')}</dt><dd class="num">{pct(past.hero.annual)}</dd></div>
            <div><dt title={t('sim.h.yocHint')}>{t('sim.h.yoc')} ⓘ</dt><dd class="num">{pct(past.hero.yoc, 2, false)}</dd></div>
            <div><dt title={t('sim.h.yopHint')}>{t('sim.h.yop')} ⓘ</dt><dd class="num">{pct(past.hero.yieldOnPrincipal, 2, false)}</dd></div>
            <div><dt title={t('sim.h.ddHint')}>{t('sim.h.dd')} ⓘ</dt><dd class="num down">{past.dailyFrom ? pct(-past.hero.maxDD) : '—'}</dd></div>
            {#if showEtf && past.etfPct != null}<div><dt>{t('sim.h.vsEtf')}</dt><dd class="num">{pct(past.hero.totalPct - past.etfPct)}</dd></div>{/if}
            {#if showPeer && past.peerPct != null}<div><dt>{t('sim.h.vsPeer')}</dt><dd class="num">{pct(past.hero.totalPct - past.peerPct)}</dd></div>{/if}
            {#if isOne && past.rows[0]}
              {const r0 = $derived(past.rows[0])}
              <div><dt>{t('sim.c.buy')}</dt><dd class="num">{r0.buy.toLocaleString(undefined, { maximumFractionDigits: r0.buy < 1000 ? 1 : 0 })}{r0.monthly ? ` (${t('sim.mark.monthly')})` : ''}</dd></div>
              <div><dt>{t('sim.c.shares')}</dt><dd class="num">{r0.shares.toFixed(1)}</dd></div>
              <div><dt>{t('sim.c.rank')}</dt><dd class="num">{r0.rank ? `${r0.rank.k}/${r0.rank.n}${r0.rank.s17 ? '*' : ''}` : '—'}</dd></div>
              <div><dt title={t('sim.cutsHint')}>{t('sim.c.cuts')} ⓘ</dt><dd class={['num', { down: r0.cuts > 0 }]}>{r0.cuts}</dd></div>
            {/if}
          </dl>
        </section>
        <section class={['card c-hist', { sel: card === 'hist' }]} data-card="hist" role="group" aria-label={t('sim.hist')} aria-current={card === 'hist'}>
          <h3>{t('sim.hist')} <span class="dim">{t('sim.histSub')}</span>
            <span class="right legend">
              <span class="sw port"></span>{portLabel}
              {#if !settings.reinvest}<span class="sw inc"></span>{t('sim.l.div')}{/if}
              {#if hs.etf}<span class="sw etf"></span>{t('sim.l.etf')}{/if}
              {#if hs.peer}<span class="sw peer"></span>{t('sim.l.peer')}{/if}
              <button type="button" class="tok" title="P" onclick={steps.pct}>{view.pct ? '%' : lang === 'ja' ? '円' : '¥'}</button>
            </span>
          </h3>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="chart" bind:clientWidth={hw} bind:clientHeight={hh} onmousemove={histMove} onmouseleave={() => (cross = -1)}>
            {#if hsc}
              <svg viewBox={`0 0 ${hw} ${hh}`} aria-label={t('sim.hist')}>
                {#each hsc.ticks as v (v)}
                  <line x1={hsc.pad.l} x2={hw - hsc.pad.r} y1={hsc.y(v)} y2={hsc.y(v)} class="grid" />
                  {#if tickText.has(v)}<text x={hw - 4} y={hsc.y(v) + 3} class="ax end">{fmtV(v)}</text>{/if}
                {/each}
                <path class="base" fill="none" d={hs.base.map((v, k) => `${k ? `L${hsc.x(k).toFixed(1)},${hsc.y(hs.base[k - 1]!).toFixed(1)}L` : 'M'}${hsc.x(k).toFixed(1)},${hsc.y(v).toFixed(1)}`).join('')} />
                {#if !settings.reinvest}
                  <path class="band" d={bandPath} />
                {/if}
                {#if hs.peer}<path class="ln peer" d={hsc.path(hs.peer)} />{/if}
                {#if hs.etf}<path class="ln etf" d={hsc.path(hs.etf)} />{/if}
                <path class="ln port" d={hsc.path(hs.port)} />
                {#each ends as e (e.cls)}
                  <text x={hw - hsc.pad.r + 4} y={e.ly} class={`endl ${e.cls}`}>{e.label}</text>
                  <text x={hw - hsc.pad.r + 4} y={e.ly + 11} class="endv num">{fmtV(e.v)}</text>
                {/each}
                {#if ci >= 0}
                  <line x1={hsc.x(ci)} x2={hsc.x(ci)} y1={hsc.pad.t} y2={hh - hsc.pad.b} class="cross" />
                  <circle cx={hsc.x(ci)} cy={hsc.y(hs.port[ci]!)} r="3" class="dot" />
                {/if}
                <text x={hsc.pad.l} y={hh - 4} class="ax">{past.dates[0]}</text>
                <text x={hw - hsc.pad.r} y={hh - 4} class="ax end">{past.dates.at(-1)}</text>
              </svg>
              {#if ci >= 0}
                <div class="tip" style:left={hsc.x(ci) > hw / 2 ? undefined : `${hsc.x(ci) + 10}px`} style:right={hsc.x(ci) > hw / 2 ? `${hw - hsc.x(ci) + 10}px` : undefined}>
                  <div class="num">{past.dates[ci]}</div>
                  <div><span class="sw port"></span>{portLabel} <b class="num">{fmtV(hs.port[ci]!)}</b></div>
                  {#if !settings.reinvest}<div><span class="sw inc"></span>{t('sim.l.div')} <b class="num">{yen(past.received[ci]!, lang)}</b></div>{/if}
                  {#if hs.etf}<div><span class="sw etf"></span>{t('sim.l.etf')} <b class="num">{fmtV(hs.etf[ci]!)}</b></div>{/if}
                  {#if hs.peer}<div><span class="sw peer"></span>{t('sim.l.peer')} <b class="num">{fmtV(hs.peer[ci]!)}</b></div>{/if}
                </div>
              {/if}
            {/if}
          </div>
        </section>
        <section class={['card c-years', { sel: card === 'years' }]} data-card="years" role="group" aria-label={t('sim.years')} aria-current={card === 'years'}>
          <h3>{t('sim.years')} <span class="dim">{t('sim.yearsSub')}</span>
            {#if settings.reinvest}<span class="right legend"><span class="sw inc"></span>{t('sim.l.div')}<span class="sw extra"></span>{t('sim.l.extra')}</span>{/if}
          </h3>
          <div class="chart bars" bind:clientWidth={yw} bind:clientHeight={yh}>
            {#if yw > 40 && yh > 40}
              {const n = $derived(past.years.length)}
              {const bw = $derived(Math.min(56, (yw / n) * 0.6))}
              <svg viewBox={`0 0 ${yw} ${yh}`} aria-label={t('sim.years')}>
                {#each past.years as y, i (y.year)}
                  {const x = $derived((yw * (i + 0.5)) / n)}
                  {const hgt = $derived(((yh - 34) * y.received) / ymax)}
                  {const he = $derived(((yh - 34) * y.extra) / ymax)}
                  <rect x={x - bw / 2} y={yh - 16 - hgt} width={bw} height={hgt} class="bar inc" />
                  {#if he > 0}<rect x={x - bw / 2} y={yh - 16 - hgt} width={bw} height={he} class="bar extra" />{/if}
                  <text x={x} y={yh - 20 - hgt} class="ax mid num">{yen(y.received, lang)}</text>
                  <text x={x} y={yh - 4} class="ax mid">{y.year}{y.partial ? '*' : ''}</text>
                {/each}
              </svg>
            {/if}
          </div>
        </section>
        {#if !isOne}
          <section class={['card c-wf', { sel: card === 'wf' }]} data-card="wf" role="group" aria-label={t('sim.wf')} aria-current={card === 'wf'} data-testid="sim-wf">
            <h3>{t('sim.wf')} <span class="dim">{t('sim.wfSub')}</span></h3>
            {#if past.decomp}
              {const steps = $derived(decompSteps(past.decomp))}
              {const lo = $derived(Math.min(0, ...steps.map((x) => Math.min(x.from, x.to))))}
              {const hi = $derived(Math.max(0, ...steps.map((x) => Math.max(x.from, x.to))))}
              {const sx = $derived((v: number) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 0))}
              <div class="wf">
                {#each steps as x (x.k)}
                  <div class={['wfrow', { total: x.k === 'total' }]}>
                    <span class="wfl">{t(`sim.wf.${x.k}` as Key)}</span>
                    <span class="wfbar"><i class={x.k === 'total' || x.k === 'etf' ? 'base' : x.v >= 0 ? 'pos' : 'neg'} style:left={`${sx(Math.min(x.from, x.to))}%`} style:width={`${Math.max(0.6, Math.abs(sx(x.to) - sx(x.from)))}%`}></i><b class="zero" style:left={`${sx(0)}%`}></b></span>
                    <span class={['wfv num', { up: x.k !== 'etf' && x.k !== 'total' && x.v > 0, down: x.k !== 'etf' && x.k !== 'total' && x.v < 0 }]}>{pct(x.v)}</span>
                  </div>
                {/each}
              </div>
              <div class="dim small">{t('sim.wfNote')}</div>
            {:else}
              <div class="dim">{t(settings.monthly > 0 ? 'sim.dcaNone' : 'sim.wfNone')}</div>
            {/if}
          </section>
          <section class={['card c-luck', { sel: card === 'luck' }]} data-card="luck" role="group" aria-label={t('sim.luck')} aria-current={card === 'luck'} data-testid="sim-luck">
            <h3>{t('sim.luck')} <span class="dim">{t('sim.luckSub')}</span></h3>
            {#if past.luck}
              {const l = $derived(past.luck)}
              {const bmax = $derived(Math.max(1, ...l.bins))}
              {const sx = $derived((v: number) => (l.hi > l.lo ? ((v - l.lo) / (l.hi - l.lo)) * 100 : 50))}
              <div class="luckline">{t('sim.luckPos', { p: pct(l.pct, 0, false), q: pct(1 - l.pct, 0, false) })}</div>
              <div class="hist" aria-hidden="true">
                {#each l.bins as b, i (i)}<i style:height={`${(b / bmax) * 100}%`}></i>{/each}
                <b class="mk mine" style:left={`${sx(l.mine)}%`} title={`${t('sim.l.port')} ${pct(l.mine)}`}></b>
                {#if past.etfPct != null && past.etfPct >= l.lo && past.etfPct <= l.hi}<b class="mk etf" style:left={`${sx(past.etfPct)}%`} title={`TOPIX ${pct(past.etfPct)}`}></b>{/if}
              </div>
              <div class="luckax num dim"><span>{pct(l.lo)}</span><span>{pct(l.hi)}</span></div>
              <div class="dim small">{t('sim.luckNote')}</div>
            {:else}
              <div class="dim">{t(settings.monthly > 0 ? 'sim.dcaNone' : 'sim.n.noPeer')}</div>
            {/if}
          </section>
        {/if}
      {/if}
      {#if tab === 'fwd' && fwd}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <section class={['card c-hero', { sel: card === 'hero' }]} data-card="hero" role="group" aria-label={t('sim.f.y1')} aria-current={card === 'hero'} onmousedown={() => (card = 'hero')}>
          <h3>{t(fwd.held ? 'sim.f.titleHeld' : 'sim.f.title', { a: money(fwd.amount) })} <span class="dim">→ {t('sim.f.y1')}</span></h3>
          <div class="big num gold" data-testid="sim-y1">{money(fwd.y1)}<span class="unit">{lang === 'ja' ? '円' : ''}</span></div>
          <dl class="kpi">
            <div><dt>{t(fwd.held ? 'sim.f.yopHeld' : 'sim.f.yop')}</dt><dd class="num">{pct(fwd.yieldOnPrincipal, 2, false)}</dd></div>
            <div><dt>{t('sim.f.cum', { h: settings.horizon })}</dt><dd class="num">{money(fwd.cum)}</dd></div>
            {#if fwd.stress}
              <div><dt title={t('sim.f.stressHint')}>{t('sim.f.stress', { y: fwd.stress.year })} ⓘ</dt><dd class="num">{money(fwd.stressY1)} <span class="down">{pct(fwd.stressDiff)}</span>{#if isOne && fwd.rows[0]}<span class="dim">{fwd.rows[0].rSrc === 's17' ? ` (${t('sim.mark.s17')})` : fwd.rows[0].rSrc === 'market' ? ` (${t('sim.mark.market')})` : ''}</span>{/if}</dd></div>
            {:else}
              <div><dt>{t('sim.l.stress')}</dt><dd class="dim">{t('sim.f.stressNone')}</dd></div>
            {/if}
            {#if isOne && fwd.rows[0]}
              {const f0 = $derived(fwd.rows[0])}
              <div><dt>{t('sim.c.d0')}</dt><dd class="num">{f0.d0.toFixed(f0.d0 < 100 ? 2 : 0)}{f0.short ? ` (${t('sim.mark.short')})` : ''}</dd></div>
              <div><dt>{t('sim.c.years')}</dt><dd class="num">{f0.years}</dd></div>
              <div><dt>{t('sim.c.g')}</dt><dd class="num">{((gc) => (typeof gc === 'number' ? pct(gc) : t(gc)))(growthCell(settings.method, f0.g))}</dd></div>
              <div><dt>{t('sim.c.growth')}</dt><dd class="num">{f0.growth5 == null ? '—' : pct(f0.growth5 / 100)}</dd></div>
              <div><dt>{t('sim.c.months')}</dt><dd class="num">{f0.exMonths.join('・') || '—'}</dd></div>
            {/if}
          </dl>
          <div class="goal" data-testid="sim-goal">
            {#if goal}
              {t(fwd.held ? 'sim.goalHeld' : 'sim.goal', goalArgs(goal, app.settings.divGoal, money, hide, MASK))}
            {:else}
              {#if IS_FREE}<span class="dim">{t('sim.goalSetFree')}</span>{:else}<button type="button" class="linkbtn" onclick={() => runAction('folioGoal')}>{t('sim.goalSet')}</button>{/if}
            {/if}
          </div>
        </section>
        <section class={['card c-fy', { sel: card === 'fy' }]} data-card="fy" role="group" aria-label={t('sim.fy')} aria-current={card === 'fy'}>
          <h3>{t('sim.fy')} <span class="dim">{t('sim.fySub')}</span>
            <span class="right legend">
              <span class="sw cumf"></span>{t('sim.fy.lCum')}
              {#if fyGeom && !fyGeom.stressSame}<span class="sw stress"></span>{t('sim.fy.lStress')}{/if}
              {#if fyGeom?.band}<span class="sw band"></span>{t('sim.fy.lBand')}{/if}
              {#if fyGeom?.principal != null}<span class="sw principal"></span>{t('sim.l.principal')}{/if}
            </span>
          </h3>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="chart" bind:clientWidth={fw} bind:clientHeight={fh} onmousemove={fyMove} onmouseleave={() => (fcross = -1)}>
            {#if fyGeom}
              {const g = $derived(fyGeom)}
              <svg viewBox={`0 0 ${fw} ${fh}`} aria-label={t('sim.fy')} data-testid="sim-fy">
                <!-- 上: その年の配当の金額の帯（年の位置にそろえる。金額と前年比） -->
                <g data-testid="sim-fy-strip">
                  <text x={g.pad.l} y={g.strip.y - 4} class="ax">{t('sim.fy.year')}</text>
                  <rect x={g.pad.l} y={g.strip.y} width={g.iw} height={g.strip.h} rx="3" class="strip" />
                  {#each g.strip.cells as c (c.i)}
                    <text x={c.x} y={g.strip.y + 13} class={['sv mid num', { hl: c.i === fci }]}>{money(c.v)}</text>
                    <text x={c.x} y={g.strip.y + 25} class={['sy mid num', { up: c.yoy != null && c.yoy > 5e-4, down: c.yoy != null && c.yoy < -5e-4 }]}>{c.yoy == null ? '—' : pct(c.yoy)}</text>
                  {/each}
                </g>
                <!-- 下段: 累計 -->
                <text x={g.pad.l} y={g.bot.y0 - g.bot.h - 4} class="ax">{t('sim.fy.cum')} · {t('sim.fy.total', { n: g.n, v: money(g.cum[g.n - 1]!) })}</text>
                {#each g.bot.ticks as v (v)}
                  <line x1={g.pad.l} x2={fw - g.pad.r} y1={g.bot.y(v)} y2={g.bot.y(v)} class="grid" />
                  <text x={fw - 4} y={g.bot.y(v) + 3} class="ax end">{money(v)}</text>
                {/each}
                <path class="area cumf" d={`M${g.slot(0).l},${g.bot.y0}${g.cum.map((v, i) => `L${g.slot(i).l},${g.bot.y(v)}L${g.slot(i).r},${g.bot.y(v)}`).join('')}L${g.slot(g.n - 1).r},${g.bot.y0}Z`} />
                {#if g.band}
                  {const b = $derived(g.band)}
                  <path class="bandarea" d={`M${b.c90.map((v, i) => `${i ? 'L' : ''}${g.slot(i).l},${g.bot.y(v)}L${g.slot(i).r},${g.bot.y(v)}`).join('')}${[...b.c10].reverse().map((v, k) => { const i = b.c10.length - 1 - k; return `L${g.slot(i).r},${g.bot.y(v)}L${g.slot(i).l},${g.bot.y(v)}` }).join('')}Z`} />
                {/if}
                {#if !g.stressSame}
                  <path class="ln stress" d={g.cumStress.map((v, i) => `${i ? 'L' : 'M'}${g.slot(i).l},${g.bot.y(v)}L${g.slot(i).r},${g.bot.y(v)}`).join('')} />
                {/if}
                {#each g.labels as i (i)}<text x={g.x(i)} y={g.bot.y(g.cum[i]!) - 3} class="dl mid num">{money(g.cum[i]!)}</text>{/each}
                {#if g.principal != null}
                  <line x1={g.pad.l} x2={fw - g.pad.r} y1={g.bot.y(g.principal)} y2={g.bot.y(g.principal)} class="base" />
                {/if}
                {#if g.payback >= 0}
                  {const pg = $derived(pillGeom(g.x(g.payback), fw - g.pad.r, t('sim.payback')))}
                  <line x1={g.x(g.payback)} x2={g.x(g.payback)} y1={g.bot.y0 - g.bot.h} y2={g.bot.y0} class="cross" />
                  <rect class="pill" x={pg.x} y={g.bot.y0 - g.bot.h - 2} width={pg.w} height="14" rx="3" />
                  <text x={pg.x + 4} y={g.bot.y0 - g.bot.h + 8} class="ax">{t('sim.payback')}</text>
                {/if}
                <!-- 横の目盛りと、十字線（2 段を貫く） -->
                {#each g.xTicks as i (i)}<text x={g.x(i)} y={fh - 4} class="ax mid">{i + 1}</text>{/each}
                {#if fci >= 0}<line x1={g.x(fci)} x2={g.x(fci)} y1={g.strip.y + g.strip.h} y2={g.bot.y0} class="cross" />{/if}
              </svg>
              {#if fwd.y1 <= 0}<div class="fyzero">{t('sim.fy.zero')}</div>{/if}
              {#if fyRead && fci >= 0}
                <div class="tip" data-testid="sim-fy-read" style:left={g.x(fci) > fw / 2 ? undefined : `${g.x(fci) + 10}px`} style:right={g.x(fci) > fw / 2 ? `${fw - g.x(fci) + 10}px` : undefined}>
                  <div>{t('sim.yearN', { n: fyRead.year })}</div>
                  <div><span class="sw inc"></span>{t('sim.fy.lYear')} <b class="num">{money(fyRead.value)}</b></div>
                  <div><span class="sw cumf"></span>{t('sim.fy.lCum')} <b class="num">{money(fyRead.cum)}</b>{#if fyRead.pct != null && !hide}<span class="dim">{t('sim.fy.readPct', { p: pct(fyRead.pct, 1, false) })}</span>{/if}</div>
                  {#if fyRead.lo != null && fyRead.hi != null}<div><span class="sw band"></span>{t('sim.fy.band', { lo: money(fyRead.lo), hi: money(fyRead.hi), clo: money(fyRead.cumLo ?? 0), chi: money(fyRead.cumHi ?? 0) })}</div>{/if}
                  {#if fyRead.stress != null}<div><span class="sw stress"></span>{t('sim.l.stress')} <b class="num">{money(fyRead.stress)}</b> · {t('sim.fy.lCum')} <b class="num">{money(fyRead.cumStress ?? 0)}</b></div>{/if}
                </div>
              {/if}
            {/if}
          </div>
          <div class="fynote dim" data-testid="sim-fy-note">
            {#if fyGeom?.stressSame && fwd.y1 > 0}{t('sim.fy.stressSame')}{/if}
            {#if fyGeom && fyGeom.principal == null && fwd.y1 > 0}{fwd.paybackYears != null ? t('sim.paybackFar', { a: money(fwd.amount), n: fwd.paybackYears, m: t(`sim.m.${settings.method}` as Key) }) : t('sim.paybackNever', { a: money(fwd.amount) })}{/if}
          </div>
        </section>
        <!-- 評価額の幅（docs/design-value-band.md §2.4）。十字線は年ごとの見込みと年の番号で共有する -->
        <section class={['card c-val', { sel: card === 'val' }]} data-card="val" role="group" aria-label={t(fwd.held ? 'sim.valHeld' : 'sim.val')} aria-current={card === 'val'} data-testid="sim-val">
          <h3>{t(fwd.held ? 'sim.valHeld' : 'sim.val')} <span class="dim">{t('sim.valSub')}</span>
            {#if fwd.value}
              <span class="right legend">
                <span class="sw band"></span>{t('sim.val.lBand')}
                <span class="sw vmid"></span>{t('sim.val.lMid')}
                <span class="sw principal"></span>{t(fwd.held ? 'sim.val.lNow' : 'sim.l.principal')}
              </span>
            {/if}
          </h3>
          {#if fwd.value && vHead && vYear}
            <div class="vhead" data-testid="sim-val-head">
              <span class="vyr">{t('sim.val.head', { n: vHead.year })}</span>
              <span class="vlo num">{money(vHead.lo)}</span>
              {#if vHead.rel != null}<span class={['vrel num', { up: vHead.rel > 5e-4, down: vHead.rel < -5e-4 }]}>{t(fwd.held ? 'sim.val.relHeld' : 'sim.val.rel', { p: pct(vHead.rel, 0) })}</span>{/if}
              <span class="dim">{t('sim.val.range')}</span>
              <span class="vhi num">{money(vHead.hi)}</span>
              <span class="vrv">· {t('sim.val.recv')} <b class="num">{money(vHead.recv)}</b></span>
              <!-- 打ち切りの札は出し入れせず、場所を取ったまま見えなくする（見出しの高さ・図の位置を変えない） -->
              <span class={['vcapw', { on: vYear.capped }]}><span class="vcap">{t('sim.val.capped')}</span><span class="dim">{t('sim.val.cappedWhy', { n: fwd.value.years })}</span></span>
            </div>
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="chart" bind:clientWidth={vw} bind:clientHeight={vh} onmousemove={valMove} onmouseleave={() => (fcross = -1)}>
              {#if vGeom}
                {const g = $derived(vGeom)}
                <svg viewBox={`0 0 ${vw} ${vh}`} aria-label={t('sim.val')} data-testid="sim-val-chart">
                  {#each g.ticks as v (v)}
                    <line x1={g.pad.l} x2={vw - g.pad.r} y1={g.y(v)} y2={g.y(v)} class="grid" />
                    <text x={vw - 4} y={g.y(v) + 3} class="ax end">{money(v)}</text>
                  {/each}
                  <path class="bandarea" d={g.area} />
                  <path class="ln vmid" d={g.mid} />
                  <line x1={g.pad.l} x2={vw - g.pad.r} y1={g.base} y2={g.base} class="base" />
                  {#each g.xTicks as i (i)}<text x={g.x(i)} y={vh - 4} class="ax mid">{i + 1}</text>{/each}
                  {#if vci >= 0}<line x1={g.x(vci)} x2={g.x(vci)} y1={g.pad.t} y2={vh - g.pad.b} class="cross" />{/if}
                </svg>
                {#if vRead && vci >= 0}
                  <div class="tip" data-testid="sim-val-read" style:left={g.x(vci) > vw / 2 ? undefined : `${g.x(vci) + 10}px`} style:right={g.x(vci) > vw / 2 ? `${vw - g.x(vci) + 10}px` : undefined}>
                    <div>{t('sim.yearN', { n: vRead.year })}</div>
                    <div><span class="sw band"></span>{t('sim.val.read', { lo: money(vRead.lo), hi: money(vRead.hi) })}</div>
                    <div>{t('sim.val.recv')} <b class="num">{money(vRead.recv)}</b></div>
                    <div>{t(fwd.held ? 'sim.val.belowHeld' : 'sim.val.below', { n: vRead.below })}</div>
                  </div>
                {/if}
              {/if}
            </div>
          {:else}
            <div class="vnone dim" data-testid="sim-val-none">
              {#if vNote}
                <span>{t(vNote.key, { n: vNote.n })}</span>
                {#if vNote.stale > 0}<span>{t('sim.val.refetchHint', { n: vNote.stale.toLocaleString() })}</span>{/if}
              {/if}
            </div>
          {/if}
          <div class="vdrop" data-testid="sim-drop">
            {#if dRead}
              <span class="vdk" title={t('sim.n.drop', { y: dRead.year, p: pct((fwd.drop?.ratio ?? 1) - 1) })}>{t('sim.drop', { y: dRead.year })} ⓘ</span>
              <span>{t('sim.drop.y1')} <b class="num">{money(dRead.v1)}</b>{#if dRead.rel != null} <span class={['num', { up: dRead.rel > 5e-4, down: dRead.rel < -5e-4 }]}>{pct(dRead.rel, 0)}</span>{/if}{#if dRead.src}<span class="dim">{dRead.src === 's17' ? ` (${t('sim.mark.s17')})` : dRead.src === 'market' ? ` (${t('sim.mark.market')})` : ''}</span>{/if}</span>
              <span class="vback">· {#if dRead.back.kind === 'above'}{t(fwd.held ? 'sim.drop.aboveHeld' : 'sim.drop.above')}{:else if dRead.back.kind === 'noDiv'}{t('sim.drop.noDiv')}{:else if dRead.back.kind === 'year'}{t(fwd.held ? 'sim.drop.backHeld' : 'sim.drop.back', { n: dRead.back.n })}{:else}{t(fwd.held ? 'sim.drop.neverHeld' : 'sim.drop.never', { h: settings.horizon })}{/if}</span>
            {:else}
              <span class="dim">{t('sim.drop.none')}</span>
            {/if}
          </div>
        </section>
        <section class={['card c-cal', { sel: card === 'cal' }]} data-card="cal" role="group" aria-label={t('sim.cal')} aria-current={card === 'cal'}>
          <h3>{t('sim.cal')}
            <span class="right"><button type="button" class="tok" title="V" onclick={steps.receipt}>{t(view.receipt ? 'sim.cal.receipt' : 'sim.cal.ex')}</button></span>
          </h3>
          <div class="months">
            {#each monthTotals as v, m (m)}
              <button type="button" class={['mcol', { on: m === msel }]} onclick={() => { card = 'cal'; msel = msel === m ? -1 : m }}>
                <span class="mbar" style:height={`${(v / mmax) * 100}%`}>
                  {#each monthBy.filter((x) => (x.ms[m] ?? 0) > 0) as x (x.id)}<i style:flex-grow={x.ms[m]}></i>{/each}
                </span>
                <span class="mv num">{v > 0 ? money(v) : ''}</span>
                <span class="ml">{monthLabel(m)}</span>
              </button>
            {/each}
          </div>
          <div class="msel dim">
            {#if !nzMonths}{t('sim.cal.none')}
            {:else if msel >= 0}
              {t('sim.cal.sel', { m: monthLabel(msel), v: money(monthTotals[msel] ?? 0), n: monthPeople.length })}
              {#each monthPeople.slice(0, 6) as x (x.id)}<span class="who">{codeOf(x.id)} {money(x.ms[msel]!)}</span>{/each}
            {/if}
          </div>
        </section>
        {#if !isOne}
          <section class={['card c-sens', { sel: card === 'sens' }]} data-card="sens" role="group" aria-label={t('sim.sens')} aria-current={card === 'sens'} data-testid="sim-sens">
            <h3>{t('sim.sens')} <span class="dim">{t('sim.sensSub')}</span></h3>
            {#if sens.length}
              <ul class="sens">
                {#each sens as x (x.id)}
                  <li>
                    <span class="nm" title={nameOf(x.id)}>{codeOf(x.id)} {nameOf(x.id)}</span>
                    <span class="num down" title={t('sim.sensZero')}>−{money(x.y1)}<span class="dim">（{pct(x.share, 0, false)}）</span></span>
                    <span class="num dim" title={t('sim.sensCut')}>{x.cut > 0 ? `−${money(x.cut)}` : '±0'}</span>
                  </li>
                {/each}
              </ul>
            {:else}
              <div class="dim">{t('sim.cal.none')}</div>
            {/if}
          </section>
        {/if}
      {/if}
      <section class={['card c-basis', { sel: card === 'basis' }]} data-card="basis" role="group" aria-label={t('sim.basisTitle')} aria-current={card === 'basis'} data-testid="sim-basis">
        <h3>{t('sim.basisTitle')}</h3>
        <ul class="notes">
          {#each notes as n (n.k)}<li class={{ warn: n.warn }}>{n.warn ? '⚠ ' : ''}{t(n.k, n.a)}</li>{/each}
        </ul>
      </section>
      {#if !isOne}
      <section class={['card c-table', { sel: card === 'table' }]} data-card="table" role="group" aria-label={t('sim.table')} aria-current={card === 'table'}>
        <h3>{t('sim.table')} <span class="dim">{t('sim.tableSub')}</span>
          <span class="dim" data-testid="sim-sort">{t('sim.sortBy', { k: cols.find((c) => c.id === (tab === 'past' ? psort : fsort))?.label() ?? '' })}</span>
          {#if tab === 'past' && past?.rows.some((r) => r.rank?.s17)}<span class="right dim">{t('sim.rank17')}</span>{/if}
        </h3>
        <div class="tbl" bind:clientWidth={tableW}>
          <table class="grid-t">
            <thead>
              <tr>{#each shownCols as c (c.id)}<th class={{ l: c.l }} style:width={c.w ? `${c.w}px` : undefined} title={c.id === 'cuts' ? t('sim.cutsHint') : undefined}><SortHead label={c.label()} l={c.l} dir={(tab === 'past' ? psort : fsort) === c.id && -1} /></th>{/each}</tr>
            </thead>
            <tbody>
              {#each rows as id, i (id)}
                <tr class={{ sel: i === row && card === 'table', stale: staleOf.has(id) }} aria-selected={i === row} data-id={id} title={staleOf.has(id) ? t('sim.stale', { d: staleOf.get(id)! }) : undefined} onclick={() => { card = 'table'; row = i; send() }}>
                  {#each shownCols as c (c.id)}
                    {const v = $derived(c.cell(id))}
                    <td class={[`c-${c.id} ${v.c ?? ''}`, { l: c.l }]}>{v.t}{#if c.id === 'code' && staleOf.has(id)}<span class="warnmark">!</span>{/if}</td>
                  {/each}
                </tr>
              {/each}
              {#if tab === 'past'}
                {#each result.excluded as x (x.id)}
                  <tr class="excl"><td class="l c-code">{codeOf(x.id)}</td><td class="l" colspan={Math.max(1, shownCols.length - 1)}>{nameOf(x.id)} — {t('sim.excludedRow')}: {t(`sim.why.${x.reason}` as Key)}</td></tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      </section>
      {/if}
    </div>
  {/if}
</div>
<div class="disclaim" role="note" data-testid="sim-disclaimer"><b>{t('sim.disclaimerLead')}</b>{t('sim.disclaimer')}</div>

<style>
  .virtual {
    flex: none;
    font-size: var(--fs-0);
    color: var(--text-2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    padding: 0 4px;
    line-height: 14px;
  }
  .src {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-3);
    font-size: var(--fs-1);
  }
  .badge {
    flex: none;
    font: inherit;
    font-size: var(--fs-1);
    background: var(--panel-3);
    color: var(--text-3);
    border: 0;
    border-radius: var(--radius);
    padding: 0 6px;
    line-height: 18px;
    cursor: pointer;
  }
  .badge.warn {
    color: var(--warn);
  }
  .badge.plain {
    cursor: default;
  }
  .asof {
    margin-left: auto;
    flex: none;
    color: var(--text-3);
    font-size: var(--fs-1);
  }
  @container (max-width: 699px) {
    .asof,
    .virtual {
      display: none;
    }
  }
  .sub {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 14px;
    padding: 0 10px 0 4px;
    border-bottom: 1px solid var(--line);
    background: var(--panel);
    flex: none;
  }
  .nav {
    display: inline-flex;
    flex: none;
    align-self: stretch;
  }
  .nav button {
    background: none;
    border: 0;
    font: inherit;
    font-size: var(--fs-2);
    padding: 0 10px;
    line-height: 30px;
    color: var(--text-3);
    cursor: pointer;
    white-space: nowrap;
  }
  .nav button.on {
    color: var(--text);
    box-shadow: inset 0 -2px 0 var(--focus);
  }
  kbd {
    font-size: var(--fs-0);
    color: var(--text-3);
    margin-left: 4px;
  }
  .cfg {
    flex: 1 1 340px;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    padding: 4px 0;
    font-size: var(--fs-1);
    color: var(--text-2);
  }
  .sent.dim {
    color: var(--text-3);
  }
  .tok {
    font: inherit;
    background: none;
    border: 0;
    padding: 0 1px;
    color: var(--text);
    border-bottom: 1px dotted var(--text-3);
    cursor: pointer;
  }
  .tok:hover {
    color: var(--focus);
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--bg);
    display: flex;
    flex-direction: column;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .loader {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 12%;
  }
  .box {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: var(--shadow);
    padding: 14px 18px;
    min-width: min(300px, calc(100cqi - 24px));
    max-width: calc(100cqi - 24px);
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
  }
  .box .ttl {
    color: var(--text);
    font-size: var(--fs-3);
  }
  .box .what {
    color: var(--text-3);
    font-size: var(--fs-1);
  }
  .bars {
    display: flex;
    gap: 3px;
    align-items: flex-end;
    height: 22px;
  }
  .bars i {
    width: 6px;
    background: var(--gold);
    border-radius: 1px;
    animation: grow 1.1s var(--ease-out) infinite;
  }
  .bars i:nth-child(2) {
    animation-delay: 0.1s;
  }
  .bars i:nth-child(3) {
    animation-delay: 0.2s;
  }
  .bars i:nth-child(4) {
    animation-delay: 0.3s;
  }
  .bars i:nth-child(5) {
    animation-delay: 0.4s;
  }
  @keyframes grow {
    0% {
      height: 3px;
    }
    60%,
    100% {
      height: 22px;
    }
  }
  .track {
    width: 160px;
    height: 2px;
    background: var(--line);
    overflow: hidden;
    border-radius: 1px;
  }
  .track span {
    display: block;
    width: 40%;
    height: 100%;
    background: var(--focus);
    animation: slide 1.2s ease-in-out infinite alternate;
  }
  @keyframes slide {
    from {
      transform: translateX(-10%);
    }
    to {
      transform: translateX(160%);
    }
  }
  :global(:root[data-reduce-motion='true']) .bars i,
  :global(:root[data-reduce-motion='true']) .track span {
    animation: none;
    height: 14px;
  }
  .state {
    padding: 40px 20px;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: center;
    color: var(--text-2);
  }
  .state .ttl {
    font-size: var(--fs-3);
    color: var(--text);
  }
  .exl {
    list-style: none;
    padding: 0;
    margin: 0;
    font-size: var(--fs-1);
    color: var(--text-3);
  }
  .dim {
    color: var(--text-3);
    font-weight: 400;
  }
  .grid {
    display: grid;
    gap: 6px;
    padding: 6px;
    /* 本文の高さいっぱい（最大化）。中身が多ければ本文がスクロールする */
    flex: 1 0 auto;
    grid-template-columns: 1fr;
    animation: fadein 260ms var(--ease-out);
  }
  :global(:root[data-reduce-motion='true']) .grid {
    animation: none;
  }
  @keyframes fadein {
    from {
      opacity: 0;
    }
  }
  .grid.past {
    grid-template-areas: 'hero' 'hist' 'years' 'wf' 'luck' 'basis' 'table';
  }
  .grid.fwd {
    grid-template-areas: 'hero' 'fy' 'val' 'cal' 'sens' 'basis' 'table';
  }
  @container (min-width: 760px) {
    .grid {
      grid-template-columns: repeat(6, 1fr);
    }
    .grid.past {
      grid-template-areas: 'hero hero hist hist hist hist' 'years years years wf wf wf' 'luck luck luck basis basis basis' 'table table table table table table';
      grid-template-rows: minmax(280px, 3fr) minmax(200px, 2fr) auto auto;
    }
    .grid.fwd {
      grid-template-areas: 'hero hero fy fy fy fy' 'val val val val val val' 'cal cal cal sens sens sens' 'basis basis basis basis basis basis' 'table table table table table table';
      grid-template-rows: minmax(260px, 3fr) minmax(240px, auto) minmax(200px, 2fr) auto auto;
    }
  }
  @container (min-width: 1180px) {
    .grid {
      grid-template-columns: repeat(12, 1fr);
    }
    .grid.past {
      grid-template-areas: 'hero hero hero hero hist hist hist hist hist hist hist hist' 'years years years years wf wf wf wf luck luck luck luck' 'basis basis basis basis basis basis basis basis basis basis basis basis' 'table table table table table table table table table table table table';
      grid-template-rows: minmax(318px, 3fr) minmax(236px, 2fr) auto auto;
    }
    /* 広い（12 列。最大化）ときは左右の列に分けてから並べる（左: ヒーロー → 月ごとの配当、右: 見込みの図 → 前提）。
       上の段はヒーローの中身の高さ、前提は中身の高さだけにして、図が残りの高さを使う。狭い（6 列）ときは上下の段のまま */
    .grid.fwd {
      grid-template-areas: 'hero hero hero hero fy fy fy fy fy fy fy fy' 'cal cal cal cal fy fy fy fy fy fy fy fy' 'sens sens sens sens val val val val val val val val' 'basis basis basis basis basis basis basis basis basis basis basis basis' 'table table table table table table table table table table table table';
      grid-template-rows: minmax(240px, auto) minmax(240px, 1fr) minmax(260px, auto) auto auto;
    }
  }
  .scope {
    display: inline-flex;
    flex: none;
    gap: 1px;
    background: var(--panel-3);
    border-radius: var(--radius);
    padding: 1px;
  }
  .scope button {
    font: inherit;
    font-size: var(--fs-1);
    background: none;
    border: 0;
    border-radius: var(--radius);
    padding: 0 8px;
    line-height: 18px;
    color: var(--text-3);
    cursor: pointer;
  }
  .scope button.on {
    background: var(--panel);
    color: var(--text);
  }
  /* 1 銘柄: 銘柄ごとの表が無い */
  .grid.one.past {
    grid-template-areas: 'hero' 'hist' 'years' 'basis';
  }
  .grid.one.fwd {
    grid-template-areas: 'hero' 'fy' 'val' 'cal' 'basis';
  }
  @container (min-width: 760px) {
    .grid.one.past {
      grid-template-areas: 'hero hero hist hist hist hist' 'years years years basis basis basis';
      grid-template-rows: minmax(280px, 3fr) minmax(200px, 2fr);
    }
    .grid.one.fwd {
      grid-template-areas: 'hero hero fy fy fy fy' 'val val val val val val' 'cal cal cal basis basis basis';
      grid-template-rows: minmax(260px, 3fr) minmax(240px, auto) minmax(200px, 2fr);
    }
  }
  @container (min-width: 1180px) {
    .grid.one.past {
      grid-template-areas: 'hero hero hero hero hist hist hist hist hist hist hist hist' 'years years years years hist hist hist hist hist hist hist hist' 'years years years years basis basis basis basis basis basis basis basis';
      grid-template-rows: minmax(240px, auto) minmax(200px, 1fr) auto;
    }
    .grid.one.fwd {
      grid-template-areas: 'hero hero hero hero fy fy fy fy fy fy fy fy' 'cal cal cal cal fy fy fy fy fy fy fy fy' 'val val val val val val val val val val val val' 'basis basis basis basis basis basis basis basis basis basis basis basis';
      grid-template-rows: minmax(240px, auto) minmax(200px, 1fr) minmax(260px, auto) auto;
    }
  }
  .c-hero {
    grid-area: hero;
  }
  .c-hist {
    grid-area: hist;
  }
  .c-years {
    grid-area: years;
  }
  .c-fy {
    grid-area: fy;
  }
  .c-val {
    grid-area: val;
  }
  .c-cal {
    grid-area: cal;
  }
  .c-wf {
    grid-area: wf;
  }
  .c-luck {
    grid-area: luck;
  }
  .wf {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--fs-1);
  }
  .wfrow {
    display: grid;
    grid-template-columns: 9em minmax(0, 1fr) 5em;
    gap: 8px;
    align-items: center;
  }
  .wfrow.total {
    border-top: 1px solid var(--line);
    padding-top: 4px;
    color: var(--text);
  }
  .wfl {
    color: var(--text-2);
  }
  .wfbar {
    position: relative;
    height: 12px;
  }
  .wfbar i {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 2px;
  }
  .wfbar i.base {
    background: var(--line-strong);
  }
  .wfbar i.pos {
    background: var(--up);
  }
  .wfbar i.neg {
    background: var(--down);
  }
  .wfbar .zero {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 1px;
    background: var(--text-3);
  }
  .wfv {
    text-align: right;
  }
  .small {
    font-size: var(--fs-0);
  }
  .luckline {
    font-size: var(--fs-2);
    color: var(--text);
  }
  .hist {
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 90px;
  }
  .hist i {
    flex: 1;
    background: var(--line-strong);
    min-height: 1px;
  }
  .hist .mk {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
  }
  .hist .mk.mine {
    background: var(--gold);
  }
  .hist .mk.etf {
    background: var(--ind1);
  }
  .luckax {
    display: flex;
    justify-content: space-between;
    font-size: var(--fs-0);
  }
  .c-sens {
    grid-area: sens;
  }
  .sens {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--fs-1);
  }
  /* 行ごとの grid なので、数字の列は幅を固定して右寄せにする（行どうしで右端をそろえる） */
  .sens li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 10em 5.5em;
    gap: 10px;
    align-items: baseline;
  }
  .sens li > .num {
    text-align: right;
    white-space: nowrap;
  }
  .sens .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  .goal {
    font-size: var(--fs-1);
    color: var(--text-2);
  }
  .linkbtn {
    font: inherit;
    background: none;
    border: 0;
    padding: 0;
    color: var(--text-3);
    border-bottom: 1px dotted var(--text-3);
    cursor: pointer;
  }
  .c-basis {
    grid-area: basis;
  }
  .c-table {
    grid-area: table;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 10px 12px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .card.sel {
    border-color: var(--focus);
  }
  h3 {
    margin: 0;
    /* 高さの決まったカードの中で 1 行分に縮まない（折り返した 2 行目が下に重ならない） */
    flex: none;
    font-size: var(--fs-2);
    font-weight: 500;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 4px 8px;
    flex-wrap: wrap;
    min-height: 20px;
  }
  h3 .right {
    margin-left: auto;
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
  }
  .legend {
    font-size: var(--fs-1);
    color: var(--text-3);
    display: flex;
    align-items: center;
    gap: 4px 6px;
    flex-wrap: wrap;
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 3px;
    border-radius: 1px;
    vertical-align: middle;
    margin-right: 2px;
  }
  .sw.port {
    background: var(--text);
  }
  .sw.inc {
    background: var(--gold);
    height: 8px;
  }
  .sw.extra {
    background: var(--gold);
    opacity: 0.45;
    height: 8px;
  }
  .sw.cap {
    background: var(--up);
    height: 8px;
  }
  .sw.etf {
    background: var(--ind1);
  }
  .sw.peer {
    background: var(--ind2);
  }
  .sw.stress {
    background: var(--down);
  }
  .sw.band {
    background: var(--text-2);
    opacity: 0.35;
    height: 8px;
  }
  .bandarea {
    fill: var(--text-2);
    opacity: 0.16;
  }
  /* 評価額の幅（docs/design-value-band.md §2.4） */
  .sw.vmid {
    background: var(--text-2);
    height: 2px;
  }
  .ln.vmid {
    stroke: var(--text-2);
    stroke-width: 1.8;
  }
  .vhead {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    font-size: var(--fs-2);
    color: var(--text-2);
  }
  .vhead .vyr {
    font-size: var(--fs-3);
  }
  .vhead .vlo {
    font-size: var(--fs-5);
    font-weight: 600;
    color: var(--text);
  }
  .vhead .vhi {
    font-size: var(--fs-4);
    font-weight: 600;
  }
  .vhead .vrv b {
    color: var(--gold);
    font-weight: 500;
  }
  .vhead .vcapw {
    display: inline-flex;
    gap: 2px 8px;
    align-items: baseline;
    visibility: hidden;
  }
  .vhead .vcapw.on {
    visibility: visible;
  }
  .vhead .vcap {
    font-size: var(--fs-1);
    color: var(--focus);
    border: 1px solid color-mix(in srgb, var(--focus) 50%, transparent);
    border-radius: var(--radius);
    padding: 0 6px;
  }
  .vnone {
    flex: 1;
    min-height: 80px;
    display: grid;
    place-items: center;
    text-align: center;
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius);
    padding: 12px;
  }
  .vdrop {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    font-size: var(--fs-2);
    color: var(--text-2);
    border-top: 1px solid var(--line-soft);
    padding-top: 6px;
  }
  .vdrop .vdk {
    color: var(--text);
    font-weight: 500;
    cursor: help;
  }
  .vdrop b {
    color: var(--text);
    font-weight: 600;
  }
  .sw.principal {
    background: var(--text-3);
    height: 1px;
  }
  .dl {
    fill: var(--text-2);
    font-size: 9px;
  }
  .dl.mid {
    text-anchor: middle;
  }
  .fyzero {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--text-3);
    font-size: var(--fs-1);
  }
  .area.cumf {
    fill: var(--gold);
    opacity: 0.32;
    stroke: var(--gold);
    stroke-width: 1;
  }
  .sw.cumf {
    background: var(--gold);
    opacity: 0.45;
    height: 8px;
  }
  .strip {
    fill: var(--panel-2);
    stroke: var(--line-soft);
  }
  .sv {
    font-size: 11px;
    fill: var(--gold);
    font-weight: 600;
  }
  .sv.hl {
    fill: var(--text);
  }
  .sy {
    font-size: 10px;
    fill: var(--text-3);
  }
  .sy.up {
    fill: var(--up);
  }
  .sy.down {
    fill: var(--down);
  }
  .fynote {
    min-height: 16px;
    font-size: var(--fs-1);
    display: flex;
    gap: 4px 12px;
    flex-wrap: wrap;
  }
  .big {
    font-size: var(--fs-5);
    font-weight: 600;
    color: var(--text);
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex-wrap: wrap;
  }
  .big.gold {
    color: var(--gold);
  }
  .unit {
    font-size: var(--fs-2);
    color: var(--text-2);
    font-weight: 400;
  }
  .chg {
    font-size: var(--fs-3);
  }
  .up {
    color: var(--up);
  }
  .down {
    color: var(--down);
  }
  .sentence {
    color: var(--text-2);
    font-size: var(--fs-2);
  }
  .stack {
    position: relative;
    display: flex;
    height: 10px;
    border-radius: 2px;
    overflow: hidden;
    background: var(--panel-3);
  }
  .stack span {
    height: 100%;
  }
  .stack .principal {
    background: var(--line-strong);
  }
  .stack .cap {
    background: var(--up);
  }
  .stack .inc {
    background: var(--gold);
  }
  .stack .mark {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 2px;
    background: var(--text);
  }
  .kpi {
    margin: 4px 0 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
    gap: 6px;
  }
  .kpi div {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 6px 8px;
    background: var(--panel-2);
    border: 1px solid var(--line-soft);
    border-radius: var(--radius);
    min-width: 0;
  }
  .kpi dt {
    font-size: var(--fs-1);
    color: var(--text-3);
  }
  .kpi dd {
    margin: 0;
    font-size: var(--fs-3);
    font-weight: 600;
    color: var(--text);
  }
  /* 広いペイン（最大化）: 大きな数字を大きく、指標のタイルはカードの残りの高さを分け合う */
  @container (min-width: 1180px) {
    .c-hero .big {
      font-size: 30px;
      letter-spacing: -0.02em;
    }
    /* 指標のタイルは高さをそろえ、カードの余った高さの中で縦の中央に置く（伸ばすと少ないときに間延びする） */
    .c-hero .kpi {
      margin-block: auto;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-auto-rows: minmax(72px, auto);
      gap: 8px;
    }
    .c-hero .kpi div {
      padding: 8px 14px;
    }
    .c-hero .kpi dd {
      font-size: var(--fs-5);
    }
  }
  .chart {
    position: relative;
    flex: 1;
    min-height: 180px;
  }
  .chart svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .chart :global(.grid) {
    stroke: var(--chart-grid);
  }
  .ax {
    fill: var(--text-3);
    font-size: 10px;
  }
  .ax.end {
    text-anchor: end;
  }
  .ax.mid {
    text-anchor: middle;
  }
  .base {
    stroke: var(--text-3);
    stroke-dasharray: 3 3;
  }
  .ln {
    fill: none;
    stroke-width: 1.6;
  }
  .ln.port {
    stroke: var(--text);
    stroke-width: 2;
  }
  .ln.etf {
    stroke: var(--ind1);
    stroke-dasharray: 5 3;
  }
  .ln.peer {
    stroke: var(--ind2);
    stroke-dasharray: 1.5 2.5;
  }
  .ln.stress {
    stroke: var(--down);
    stroke-dasharray: 4 3;
  }
  .band {
    fill: var(--gold);
    opacity: 0.35;
  }
  .endl {
    font-size: 10px;
    fill: var(--text-3);
  }
  .endl.port {
    fill: var(--text);
  }
  .endl.etf {
    fill: var(--ind1);
  }
  .endl.peer {
    fill: var(--ind2);
  }
  .endv {
    font-size: 10px;
    fill: var(--text-2);
  }
  .cross {
    stroke: var(--chart-cross);
    stroke-dasharray: 2 2;
  }
  .dot {
    fill: var(--text);
  }
  .pill {
    fill: var(--panel);
    opacity: 0.85;
  }
  .tip {
    position: absolute;
    top: 8px;
    background: var(--panel-2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    padding: 4px 8px;
    font-size: var(--fs-1);
    color: var(--text-2);
    pointer-events: none;
    white-space: nowrap;
  }
  .bar.inc {
    fill: var(--gold);
  }
  .bar.extra {
    fill: var(--panel);
    opacity: 0.45;
  }
  :global(:root[data-theme='light']) .bar.inc {
    stroke: var(--gold);
  }
  .bar.hl {
    opacity: 0.75;
  }
  .months {
    flex: 1;
    min-height: 140px;
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 4px;
  }
  .mcol {
    font: inherit;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: stretch;
    gap: 2px;
    min-width: 0;
  }
  .mcol.on .ml {
    color: var(--text);
    font-weight: 600;
  }
  .mbar {
    display: flex;
    flex-direction: column-reverse;
    gap: 1px;
    min-height: 0;
  }
  .mbar i {
    background: var(--gold);
    flex-basis: 0;
    min-height: 1px;
  }
  .mv {
    order: -1;
    font-size: 9px;
    color: var(--text-3);
    text-align: center;
    overflow: hidden;
  }
  .ml {
    font-size: var(--fs-0);
    color: var(--text-3);
    text-align: center;
  }
  .msel {
    min-height: 18px;
    font-size: var(--fs-1);
    display: flex;
    gap: 4px 10px;
    flex-wrap: wrap;
  }
  .who {
    color: var(--text-2);
  }
  .notes {
    margin: 0;
    padding-left: 16px;
    font-size: var(--fs-1);
    color: var(--text-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .notes li.warn {
    color: var(--text);
    list-style: none;
    margin-left: -14px;
  }
  .tbl {
    overflow-x: auto;
  }
  .grid-t {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--fs-1);
  }
  .grid-t th,
  .grid-t td {
    padding: 0 6px;
    height: var(--row);
    text-align: right;
    white-space: nowrap;
    border-bottom: 1px solid var(--line-soft);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* 数字は等幅・桁ぞろえ（以前は app.css の .grid th・td が漏れて当たっていた。銘柄名の列は本文の文字） */
  .grid-t td {
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .grid-t td.c-name {
    font-family: var(--font);
  }
  .grid-t th {
    color: var(--text-3);
    font-weight: 400;
    border-bottom: 1px solid var(--line);
  }
  /* 先頭の行へ戻ったら、列の見出しも見せる（表はペインごとスクロールし、見出しは貼り付かない） */
  .grid-t tbody tr:first-child {
    scroll-margin-top: var(--row);
  }
  .grid-t tr:hover td {
    background: var(--hover);
  }
  :global(.focused) .grid-t tr.sel td {
    background: var(--select-strong);
  }
  .grid-t .l {
    text-align: left;
  }
  .grid-t td.c-name {
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .grid-t tr.sel td {
    background: var(--select);
  }
  .grid-t td.gold {
    color: var(--gold);
  }
  .grid-t tr.excl td {
    color: var(--text-3);
  }
  .warnmark {
    color: var(--warn);
    margin-left: 2px;
  }
  .disclaim {
    flex: none;
    min-height: 22px;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    line-height: 1.5;
    gap: 0 4px;
    padding: 3px 10px;
    font-size: var(--fs-1);
    color: var(--text-3);
    border-top: 1px solid var(--line);
    background: var(--panel-2);
  }
  .disclaim::before {
    content: 'ⓘ';
    margin-right: 4px;
  }
  .disclaim b {
    font-weight: 500;
    color: var(--text-2);
  }
</style>
