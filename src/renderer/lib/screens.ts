// 名前を付けたスクリーン（FR-SC4, SC12〜SC16）の操作。スクリーナーのペインとスクリーン一覧の両方から使う。
import { FIELD_BY_ID } from '@shared/fields'
import { type Match, matchText } from '@shared/match'
import type { Condition, SavedScreen } from '@shared/types'
import { app, ask3, promptDialog, saveScreens, screenName, t, toast } from '../stores/app.svelte'
import { allEntries, allPanes, type PaneNode, patchState, setPreset } from '../stores/layout.svelte'
import { revealPane } from './commands'
import { withoutLeadingOr } from './conditionEdit'
import { IS_FREE } from './windowSlot'

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** 既定のスクリーンのうち、利用者が消したもの（FR-SC15。ID で見る。編集したものは「ある」として戻さない） */
export function missingDefaults(defs: readonly SavedScreen[], screens: readonly SavedScreen[]): SavedScreen[] {
  const have = new Set(screens.map((s) => s.id))
  return defs.filter((d) => !have.has(d.id))
}
/**
 * 消した既定のスクリーンを末尾に足し、足した件数を返す（FR-SC15。編集したものは上書きしない）。
 * 既定は Core から届くので、届く前に呼ばれても待ってから足す。
 * 足すのは呼んだ時点で消えていたものだけ（待つ間に消したものは戻さず、待つ間に戻ったものは二重に足さない）
 */
export async function restoreDefaults(defs: Promise<readonly SavedScreen[]>): Promise<number> {
  const before = [...app.screens] // 一覧はその場で書き換わることがあるので写す
  const loaded = await defs
  const add = missingDefaults(loaded, [...before, ...app.screens])
  if (!add.length) return 0
  app.screens = [...app.screens, ...clone(add)] // 受け取った既定を、このあとの編集と共有しない
  saveScreens()
  return add.length
}
export function screenOf(pane: PaneNode): SavedScreen | undefined {
  return app.screens.find((s) => s.id === pane.state.screenId)
}
export function condsOf(pane: PaneNode): Condition[] {
  const c = pane.state.conds as Condition[] | undefined
  if (c) return c
  return clone(screenOf(pane)?.conditions ?? app.screens[0]?.conditions ?? [])
}
const DEFAULT_SORT = { k: 'income.yield', dir: -1 as 1 | -1 }
/** 結果表の並べ替え・列・上位 N 件（ペインの状態に無ければ、開いているスクリーンの値） */
export function extrasOf(pane: PaneNode): { sort: { k: string; dir: 1 | -1 }; columns?: string[]; limit?: number } {
  const s = screenOf(pane)
  const st = pane.state as { sort?: { k: string; dir: 1 | -1 }; cols?: string[]; limit?: number }
  const sort = st.sort ?? (s?.sort ? { k: s.sort.field, dir: s.sort.dir } : DEFAULT_SORT)
  const columns = st.cols ?? s?.columns
  const limit = 'limit' in st ? st.limit : s?.limit
  return { sort, ...(columns ? { columns } : {}), ...(limit ? { limit } : {}) }
}
export function isDirty(pane: PaneNode): boolean {
  const s = screenOf(pane)
  return !s || JSON.stringify(s.conditions) !== JSON.stringify(condsOf(pane)) || (s.limit ?? 0) !== (extrasOf(pane).limit ?? 0)
}
function writeExtras(s: SavedScreen, pane: PaneNode): void {
  const x = extrasOf(pane)
  s.sort = { field: x.sort.k, dir: x.sort.dir }
  if (x.columns) s.columns = [...x.columns]
  else delete s.columns
  if (x.limit) s.limit = x.limit
  else delete s.limit
}
export function setConds(pane: PaneNode, conds: Condition[]): void {
  // 先頭の条件に「または」を残さない（先頭を消して繰り上がったとき・並べ替えたとき）
  const next = withoutLeadingOr(conds)
  patchState(pane, { conds: next })
  app.liveConds = clone(next)
  // グリッドの「今のスクリーン」がどのスクリーンから来たか（スクリーンを消したとき、表示中のものかを見分ける。removeScreen）
  app.liveScreenId = (pane.state.screenId as string | undefined) ?? null
}
export function saveScreen(pane: PaneNode): void {
  const s = screenOf(pane)
  if (!s) {
    void saveScreenAs(pane)
    return
  }
  s.conditions = clone(condsOf(pane))
  writeExtras(s, pane)
  s.updated = Date.now()
  saveScreens()
  toast(t('scr.saved', { name: screenName(s) }))
}
export async function saveScreenAs(pane: PaneNode): Promise<void> {
  const base = screenOf(pane)
  const name = await promptDialog(t('scr.saveAsTitle'), base ? t('scr.copyOf', { name: screenName(base) }) : '')
  if (!name) return
  const now = Date.now()
  const s: SavedScreen = {
    id: newScreenId(now),
    name: { ja: name, en: name },
    conditions: clone(condsOf(pane)),
    created: now,
    updated: now,
  }
  writeExtras(s, pane)
  app.screens.push(s)
  saveScreens()
  patchState(pane, { screenId: s.id })
  toast(t('scr.saved', { name }))
}
export async function renameScreen(pane: PaneNode): Promise<void> {
  const s = screenOf(pane)
  if (!s) return
  const name = await promptDialog(t('scr.renameTitle'), screenName(s))
  if (!name) return
  s.name = { ja: name, en: name }
  saveScreens()
}
/** 別のスクリーンを開く。保存されていない変更があれば「保存 / 破棄 / キャンセル」を尋ねる（FR-SC13） */
export async function openScreen(pane: PaneNode, id: string): Promise<void> {
  if (pane.state.screenId === id && !isDirty(pane)) return
  if (isDirty(pane) && screenOf(pane)) {
    const r = await ask3(t('scr.unsavedTitle'), t('scr.unsavedBody'))
    if (r === 'cancel') return
    if (r === 'save') saveScreen(pane)
  }
  const s = app.screens.find((x) => x.id === id)
  if (!s) return
  patchState(pane, {
    screenId: id,
    conds: clone(s.conditions),
    sel: 0,
    sort: s.sort ? { k: s.sort.field, dir: s.sort.dir } : undefined,
    cols: s.columns ? [...s.columns] : undefined,
    limit: s.limit,
  })
  app.liveConds = clone(s.conditions)
  app.liveScreenId = id
}
/**
 * スクリーンを消す（Ctrl+O の一覧の Delete）。そのスクリーンを開いていたペインは、残った最初のスクリーンを開く
 * （消した ID が残ると「無題のスクリーン・変更あり」になるため）。すべてのタブとドロワーのペインが対象
 */
export function removeScreen(id: string): void {
  app.screens = app.screens.filter((s) => s.id !== id)
  saveScreens()
  const next = app.screens[0]
  // グリッドの「今のスクリーン」を替えるのは、消したのが表示中のスクリーンのときだけ（別の場所のスクリーナーが開いていた
  // スクリーンを消しても、表示中のスクリーンの直しかけの条件を上書きしない）。まだ開き直していなければ今のタブのペインで見る
  const reopened =
    app.liveScreenId === id || (app.liveScreenId == null && allPanes().some((p) => p.widget === 'screener' && p.state.screenId === id))
  for (const entry of allEntries())
    for (const p of allPanes(entry))
      if (p.widget === 'screener' && p.state.screenId === id) {
        patchState(p, {
          screenId: next?.id,
          conds: clone(next?.conditions ?? []),
          sort: next?.sort ? { k: next.sort.field, dir: next.sort.dir } : undefined,
          cols: next?.columns ? [...next.columns] : undefined,
          limit: next?.limit,
        })
      }
  // グリッドの「スクリーナーの結果（表示中）」も、ペインが開き直したスクリーンに合わせる（消したスクリーンの条件を残さない。FR-G1）
  if (reopened) {
    app.liveConds = clone(next?.conditions ?? [])
    app.liveScreenId = next?.id ?? null
  }
}
/** 新しいスクリーンの ID（作った時刻から。同じミリ秒に続けて作っても、ほかのスクリーンと重ならないようにずらす） */
export function newScreenId(now = Date.now()): string {
  const have = new Set(app.screens.map((s) => s.id))
  let n = now
  while (have.has(`s${n.toString(36)}`)) n++
  return `s${n.toString(36)}`
}
/** コマンドバーに出すスクリーニング条件（フリー N はスクリーナーを置かないので出さない。FR-L7） */
export function paletteScreens(): SavedScreen[] {
  return IS_FREE ? [] : app.screens
}
/** グリッドの「スクリーナーの結果（表示中）」の条件。スクリーナーで条件をすべて消したら空（全銘柄）、まだ触っていなければ最初のスクリーン */
export function liveConditions(): Condition[] {
  return app.liveConds ?? app.screens[0]?.conditions ?? []
}
/** ペインを閉じる前に、保存されていないスクリーンの変更を尋ねる（FR-SC13）。閉じてよければ true */
export async function confirmCloseScreen(pane: PaneNode | null | undefined): Promise<boolean> {
  if (pane?.widget !== 'screener' || !isDirty(pane) || !screenOf(pane)) return true
  const r = await ask3(t('scr.unsavedTitle'), t('scr.unsavedBody'))
  if (r === 'cancel') return false
  if (r === 'save') saveScreen(pane)
  return true
}
/** スクリーン一覧・コマンドバーから開く。スクリーナーのペインが無ければスクリーナーのレイアウトに切り替える */
export function openScreenAnywhere(id: string): void {
  if (IS_FREE) return // フリー N にはスクリーナーのタブが無い（1 枚目のレイアウトに切り替えない。FR-L7）
  let p = allPanes().find((x) => x.widget === 'screener')
  if (!p) {
    setPreset('screener')
    p = allPanes().find((x) => x.widget === 'screener')
  }
  if (!p) return
  revealPane(p) // ドロワーの中のスクリーナー（グリッド・フリーのタブ）は、ドロワーを開いて見せる
  void openScreen(p, id)
}

/** スクリーニング条件の一覧（Ctrl+O）の行: 名前で絞り込み（条件の指標の名前でも当たる）、並びは保存の順のまま（Alt+↑↓ で並べ替えるため） */
export function screenRows(screens: readonly SavedScreen[], q: string): { s: SavedScreen; ranges: Match['ranges'] }[] {
  const lang = app.settings.lang
  const out: { s: SavedScreen; ranges: Match['ranges'] }[] = []
  for (const s of screens) {
    const m = matchText(
      q,
      screenName(s),
      s.conditions.map((c) => FIELD_BY_ID.get(c.field)?.label[lang] ?? c.field),
    )
    if (m) out.push({ s, ranges: m.ranges })
  }
  return out
}
