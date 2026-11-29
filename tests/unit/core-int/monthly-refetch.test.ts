// 月次系列の取り直し（FR-D10・FR-S7。docs/design-value-band.md §14。L3）。値はスタブの架空の値
import { MONTHLY_PER_DAY } from '@shared/pace'
import { afterAll, describe, expect, it } from 'vitest'
import { makeCore } from '../../support/core'

const core = makeCore()
const { call } = core
afterAll(() => core.dispose())
const db = () => core.svc.repo.db
const itemsOf = (id: number) => JSON.parse(db().get<{ items: string }>('SELECT items FROM jobs WHERE id = ?', id)!.items) as string[]
const setMonthly = (ids: string[], at: string) => {
  for (const id of ids) db().run('UPDATE fetch_state SET last_monthly = ?, fails = 0 WHERE id = ?', at, id)
}
const OLD = '2024-01-01T00:00:00.000Z'

describe('FR-D10 古い月次系列', () => {
  it('取ってから 365 日以上経った銘柄は古い（取った日の古い順）。10 年分の配当を入れる前の版で取った銘柄も古い', async () => {
    await core.idle()
    const repo = core.svc.repo
    const now = new Date('2026-11-13T09:00:00Z')
    setMonthly(['JP:8058'], '2025-06-01T00:00:00.000Z')
    setMonthly(['JP:8001'], OLD)
    const s = repo.staleMonthly('', now)
    expect(s.slice(0, 2)).toEqual(['JP:8001', 'JP:8058'])
    // 版の日付より前に取った銘柄（2026-11-01 は 1 年以内でも古い）
    setMonthly(['JP:8031'], '2026-11-01T00:00:00.000Z')
    expect(repo.staleMonthly('', now)).not.toContain('JP:8031')
    expect(repo.staleMonthly('2026-11-14', now)).toContain('JP:8031')
    // 取得に失敗したばかりの銘柄は見送る
    db().run(`UPDATE fetch_state SET fails = 1, last_error_at = '2026-11-12T00:00:00.000Z' WHERE id = 'JP:8001'`)
    expect(repo.staleMonthly('', now)).not.toContain('JP:8001')
    db().run(`UPDATE fetch_state SET fails = 0, last_error_at = NULL WHERE id = 'JP:8001'`)
  })
  it('data.status は古い銘柄の数を返す', async () => {
    const st = await call('data.status', {})
    expect(st.monthlyStale).toBe(core.svc.repo.staleMonthly('').length)
    expect(st.monthlyStale).toBeGreaterThan(0)
  })
  it('日々の更新は、古い銘柄を 1 日の上限まで月次系列の項目に入れる', () => {
    const all = db()
      .all<{ id: string }>('SELECT id FROM fetch_state WHERE last_monthly IS NOT NULL')
      .map((x) => x.id)
    setMonthly(all, OLD)
    const items = core.svc.jobs.planFor('daily').filter((x) => x.startsWith('M:'))
    expect(items.length).toBe(Math.min(MONTHLY_PER_DAY, core.svc.repo.staleMonthly('').length))
    expect(items.length).toBeGreaterThan(0)
  })
  it('設定のボタン（jobs.start monthly）は古い銘柄だけを月次系列のジョブにする。古い銘柄が無ければ 0', async () => {
    const stale = core.svc.repo.staleMonthly('')
    const id = await call('jobs.start', { kind: 'monthly' })
    expect(id).toBeGreaterThan(0)
    expect(itemsOf(id)).toEqual(stale.map((x) => `M:${x}`))
    await core.idle()
    expect(core.svc.repo.staleMonthly('')).toEqual([])
    expect(await call('jobs.start', { kind: 'monthly' })).toBe(0)
    expect((await call('data.status', {})).monthlyStale).toBe(0)
  })
})

describe('FR-D10 日々の更新は、待っている月次系列の取り直しと重ねない（実装のレビュー）', () => {
  it('設定のボタンのジョブが待っている銘柄は、日々の更新の項目に入れない', async () => {
    await core.idle()
    const all = db()
      .all<{ id: string }>('SELECT id FROM fetch_state WHERE last_monthly IS NOT NULL')
      .map((x) => x.id)
    setMonthly(all, OLD)
    const id = core.svc.jobs.enqueue('monthly', ['M:JP:8058'])
    expect(id).toBeGreaterThan(0)
    const items = core.svc.jobs.planFor('daily')
    expect(items).not.toContain('M:JP:8058')
    expect(items.some((x) => x.startsWith('M:'))).toBe(true)
    await core.idle()
  })
})

describe('FR-S7 FR-D10 銘柄を指定した取り直しは月次系列も取る', () => {
  it('日足（全期間）に続けて月次系列の項目を積む', async () => {
    const id = await call('jobs.refetch', { ids: ['JP:8058', 'JP:8001'] })
    expect(itemsOf(id)).toEqual(['F:JP:8058', 'F:JP:8001', 'M:JP:8058', 'M:JP:8001'])
    await core.idle()
  })
})
