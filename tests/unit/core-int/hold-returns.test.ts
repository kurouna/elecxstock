// 持った期間ごとの結果と今の利回り以上だった月: info.extra（docs/design-value-band.md §3。L3）。値はスタブの架空の値
import { monthsAtOrAbove } from '@shared/yieldPath'
import { afterAll, describe, expect, it } from 'vitest'
import { makeCore } from '../../support/core'

const core = makeCore()
const { call } = core
afterAll(() => core.dispose())

describe('FR-I12 info.extra の holdReturns', () => {
  it('8058・8951: 1・3・5 年の行。月末の範囲・いちばん悪かった月・同じ月の TOPIX（配当込み）', async () => {
    for (const id of ['JP:8058', 'JP:8951']) {
      const h = (await call('info.extra', { id })).holdReturns
      expect(h, id).not.toBeNull()
      expect(h!.rows.length, id).toBeGreaterThan(0)
      expect(h!.from < h!.to).toBe(true)
      for (const r of h!.rows) {
        expect(r.n).toBeGreaterThanOrEqual(12)
        expect(r.win).toBeLessThanOrEqual(r.n)
        expect(r.p10).toBeLessThanOrEqual(r.p90)
        expect(r.worst.start <= r.last).toBe(true)
      }
      expect(h!.rows[0]!.topix50).not.toBeNull()
    }
  })
  it('無配に転じた 8002 にも出す（値段だけ）。上場 12 か月未満の 1605・指数には出さない', async () => {
    expect((await call('info.extra', { id: 'JP:8002' })).holdReturns).not.toBeNull()
    expect((await call('info.extra', { id: 'JP:1605' })).holdReturns).toBeNull()
    expect((await call('info.extra', { id: 'IDX:N225' })).holdReturns).toBeNull()
  })
})

describe('FR-I13 今の利回り以上だった月（info.extra の yieldPath と指標の実績利回りから）', () => {
  it('8058 は数えられる。無配に転じた 8002 は出さない', async () => {
    const x = await call('info.extra', { id: 'JP:8058' })
    const [m] = await call('metrics.get', { ids: ['JP:8058'] })
    const r = monthsAtOrAbove(x.yieldPath, m!.yieldTrailing)!
    expect(r.n).toBeGreaterThanOrEqual(12)
    expect(r.k).toBeLessThanOrEqual(r.n)
    const y = await call('info.extra', { id: 'JP:8002' })
    const [m2] = await call('metrics.get', { ids: ['JP:8002'] })
    expect(monthsAtOrAbove(y.yieldPath, m2!.yieldTrailing)).toBeNull()
  })
})
