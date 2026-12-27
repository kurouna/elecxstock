// 保有のペインの並べ替え（FR-H13）。値はすべて架空
import type { Holding } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { stubWindow } from '../../support/window'

stubWindow()
const { HOLDING_COLS, nextHoldingSort, sortHoldings } = await import('../../../src/renderer/lib/holdingSort')

const item = (code: string, quantity: number, value: number | null, yoc: number | null = null) =>
  ({ h: { code, account: 'tokutei', quantity, avgCost: 1 } as Holding, v: { value, yoc } }) as Parameters<typeof sortHoldings>[0][number]
const rows = [item('7203', 3, 200, 1), item('130A', 1, null), item('1301', 2, 300, 2)]
const names: Record<string, string> = { '7203': 'ア', '130A': 'イ', '1301': 'ウ' }
const by = (k?: string, dir: 1 | -1 = 1) => sortHoldings(rows, k ? { k, dir } : undefined, (h) => names[h.code]!).map((r) => r.h.code)

describe('保有の並べ替え（FR-H13）', () => {
  it('並べ替えていない・知らない列は評価額の大きい順（元の配列は変えない）', () => {
    expect(by()).toEqual(['1301', '7203', '130A'])
    expect(by('nope')).toEqual(['1301', '7203', '130A'])
    expect(rows.map((r) => r.h.code)).toEqual(['7203', '130A', '1301'])
  })
  it('コード・銘柄名・数量で並ぶ', () => {
    expect(by('code')).toEqual(['1301', '130A', '7203'])
    expect(by('name', -1)).toEqual(['1301', '130A', '7203'])
    expect(by('qty', -1)).toEqual(['7203', '1301', '130A'])
  })
  it('値の無い行は、どちらの向きでも最後', () => {
    expect(by('yoc', 1)).toEqual(['7203', '1301', '130A'])
    expect(by('yoc', -1)).toEqual(['1301', '7203', '130A'])
  })
  it('コードと銘柄名は昇順 → 降順 → 解除、ほかは降順 → 昇順をくり返す', () => {
    for (const { id: k } of HOLDING_COLS) {
      const a = nextHoldingSort(undefined, k)
      const b = nextHoldingSort(a, k)
      const c = nextHoldingSort(b, k)
      const text = k === 'code' || k === 'name'
      expect([a?.dir, b?.dir, c?.dir], k).toEqual(text ? [1, -1, undefined] : [-1, 1, -1])
    }
    expect(nextHoldingSort({ k: 'code', dir: 1 }, 'nope')).toBeUndefined()
  })
})
