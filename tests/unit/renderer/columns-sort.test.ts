// ウォッチリストの見出しの並べ替え（FR-W11）。値はすべて架空
import type { Instrument, InstrumentId } from '@shared/types'
import { afterEach, describe, expect, it } from 'vitest'
import { stubWindow } from '../../support/window'

stubWindow()
const { COLUMN_BY_ID, listSortColumn, nextColumnSort, sortByKey, sortIds } = await import('../../../src/renderer/lib/columns')
const { app } = await import('../../../src/renderer/stores/app.svelte')

const add = (code: string, nameJa: string, nameEn: string) =>
  app.instruments.set(`JP:${code}`, { id: `JP:${code}`, code, nameJa, nameEn, market: 'P', kind: 'stock', status: 'active' } as Instrument)
const lang = app.settings.lang

afterEach(() => {
  app.instruments.clear()
  app.settings.lang = lang
})

describe('見出しの並べ替え（FR-W11）', () => {
  it.each(['code', 'name'])('%s は昇順 → 降順 → 解除をくり返す', (k) => {
    const a = nextColumnSort(undefined, k)
    const b = nextColumnSort(a, k)
    expect([a, b, nextColumnSort(b, k)]).toEqual([{ k, dir: 1 }, { k, dir: -1 }, undefined])
  })
  it('数値の列は降順 → 昇順 → 降順', () => {
    const k = 'price.close'
    const a = nextColumnSort(undefined, k)
    const b = nextColumnSort(a, k)
    expect([a, b, nextColumnSort(b, k)]).toEqual([
      { k, dir: -1 },
      { k, dir: 1 },
      { k, dir: -1 },
    ])
  })
  it('別の列に移ると、その列の最初の向きから', () => {
    expect(nextColumnSort({ k: 'price.close', dir: 1 }, 'name')).toEqual({ k: 'name', dir: 1 })
    expect(nextColumnSort({ k: 'code', dir: 1 }, 'price.close')).toEqual({ k: 'price.close', dir: -1 })
  })
  it('並べ替えられない列（★）・知らない列は解除', () => {
    expect(nextColumnSort({ k: 'code', dir: 1 }, 'star')).toBeUndefined()
    expect(nextColumnSort({ k: 'code', dir: 1 }, 'nope')).toBeUndefined()
  })
  it('コードは英字入りも、銘柄名は表示している言語の名前で並ぶ', () => {
    add('9001', 'アイ', 'Charlie')
    add('130A', 'ウエ', 'Alpha')
    add('1301', 'イロ', 'Bravo')
    const ids = ['JP:9001', 'JP:130A', 'JP:1301'] as InstrumentId[]
    const by = (k: string, dir: 1 | -1) => sortIds(ids, listSortColumn(k), dir).map((x) => x.slice(3))
    expect(by('code', 1)).toEqual(['1301', '130A', '9001'])
    expect(by('code', -1)).toEqual(['9001', '130A', '1301'])
    app.settings.lang = 'ja'
    expect(by('name', 1)).toEqual(['9001', '1301', '130A'])
    app.settings.lang = 'en'
    expect(by('name', 1)).toEqual(['130A', '1301', '9001'])
  })
  it('銘柄の一覧に無い銘柄が混ざっても、画面に出しているコード・名前の順に並ぶ', () => {
    add('7203', '7203 の名前', 'N7203')
    add('130A', '130A の名前', 'N130A')
    const ids = ['JP:9001', 'JP:7203', 'JP:1301', 'JP:130A'] as InstrumentId[]
    const by = (k: string) => sortIds(ids, listSortColumn(k), 1).map((x) => x.slice(3))
    expect(by('code')).toEqual(['1301', '130A', '7203', '9001'])
    app.settings.lang = 'ja'
    expect(by('name')).toEqual(['1301', '130A', '7203', '9001'])
  })
  it('値の無い銘柄は、どちらの向きでも最後。同じ値は元の順', () => {
    const v: Record<string, number | null> = { a: null, b: 2, c: -1, d: 2, e: null, f: 0 }
    const by = (dir: 1 | -1) => sortByKey(Object.keys(v), (k) => v[k]!, dir).join('')
    expect(by(1)).toBe('cfbdae')
    expect(by(-1)).toBe('bdfcae')
  })
  it('銘柄名の並べ替えはウォッチリストだけ（列の定義を共有するスクリーナーなどでは、結果の順のまま）', () => {
    add('9001', 'アイ', 'Charlie')
    add('130A', 'ウエ', 'Alpha')
    const ids = ['JP:9001', 'JP:130A'] as InstrumentId[]
    expect(sortIds(ids, COLUMN_BY_ID.get('name'), -1)).toEqual(ids)
    expect(sortIds(ids, COLUMN_BY_ID.get('name'), 1)).toEqual(ids)
  })
})
