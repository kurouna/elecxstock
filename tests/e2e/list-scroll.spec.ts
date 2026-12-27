// 一覧のスクロールと見出し（FR-V2, FR-SC3, FR-MB4, FR-BR3, FR-BR4, FR-AL7, FR-PF6, FR-NW1）: 並べ替えると先頭に戻り、キーで上へ戻っても、
// 選んだ行が貼り付いた見出しに隠れない。ウォッチリストは watchlist.spec.ts、保有は holdings.spec.ts。値はスタブ（架空）
import {
  covered,
  expect,
  expectSortScrollsToTop,
  focusPane,
  freeTab,
  holdings,
  keys,
  pane,
  SCROLL_CODES,
  TEST_NOW,
  tab,
  test,
} from './support'

test.describe('並べ替えたら先頭から・見出しに隠れない（FR-V2, FR-SC3, FR-MB4, FR-BR3, FR-BR4）', () => {
  for (const [name, widget, state] of [
    ['マーケット一覧', 'board', {}],
    ['騰落の業種別', 'breadth', { tab: 'sector' }],
    ['騰落の中の銘柄', 'breadth', { tab: 'market', drill: 'P' }],
    ['ランキング', 'ranking', { mk: 4 }],
    ['スクリーナー', 'screener', { conditions: [] }],
  ] as const)
    test(name, async ({ start }) => {
      const { page } = await start({ layout: freeTab(pane(widget, { ...state })), viewport: { width: 1200, height: 400 } })
      await expectSortScrollsToTop(page, page.locator(`[data-widget="${widget}"]`))
    })
})

test.describe('ほかの一覧でも、選んだ行が見出し・合計に隠れない（FR-AL7, FR-PF6, FR-NW1）', () => {
  test('ポートフォリオの表（分類ごとの資産・配当の一覧）', async ({ start }) => {
    const { page } = await start({ user: { holdings: holdings(SCROLL_CODES.map((code) => ({ code, quantity: 100, avgCost: 100 }))) } })
    await tab(page, 'folio')
    const f = page.locator('[data-widget="folio"]')
    for (const card of ['ptab', 'dtab']) {
      const c = f.locator(`.c-${card}`)
      await c.getByRole('radio', { name: '銘柄', exact: true }).click()
      for (let i = 0; i < 12 && !(await c.evaluate((e) => e.classList.contains('focus'))); i++) await keys(page, 'Tab')
      await expect(c).toHaveClass(/focus/)
      await expect(c.locator('tbody tr').nth(20)).toBeAttached()
      for (const k of ['End', 'Home', 'PageDown', 'PageDown', 'PageUp', 'End', 'PageUp', 'PageUp']) {
        await keys(page, k)
        await expect.poll(() => covered(c), `${card} ${k}`).toBeLessThanOrEqual(1)
      }
      // 選んでいる行を動かさずにスクロールしていても、並べ替えたら先頭から
      await keys(page, 'Home')
      const box = c.locator('table').locator('..')
      await box.evaluate((e) => e.scrollTo(0, 200))
      await keys(page, 's')
      await expect.poll(() => box.evaluate((e) => e.scrollTop), card).toBe(0)
    }
  })

  test('アラートの一覧', async ({ start }) => {
    const alerts = SCROLL_CODES.map((code) => ({
      id: `a${code}`,
      target: { kind: 'symbol', id: `JP:${code}` },
      conditions: [{ field: 'price.close', op: '>=', value: 9_999_999 }],
      basis: '2026-11-13',
      repeat: false,
      enabled: true,
      created: TEST_NOW,
    }))
    const { page } = await start({ user: { alerts } })
    await keys(page, 'Control+Alt+l')
    const pop = page.locator('.dialog.alerts')
    await expect(pop.locator('tbody tr')).toHaveCount(alerts.length)
    for (const k of ['End', 'Home']) {
      await keys(page, k)
      await expect(pop.locator('tbody tr')[k === 'End' ? 'last' : 'first']()).toHaveClass(/sel/)
      await expect.poll(() => covered(pop), k).toBeLessThanOrEqual(1)
    }
  })

  test('ニュースの見出し（日付の行）。タブを替えたら先頭から', async ({ start }) => {
    const { page } = await start({
      news: {
        enabled: true,
        interval: 10,
        feeds: {},
        acceptedDefaults: ['ja.jpxmkt', 'ja.jpxnews', 'ja.boj', 'en.bbgmkt', 'en.boj', 'en.jpx'],
      },
      layout: freeTab(pane('news', { preview: false })),
      viewport: { width: 1200, height: 300 },
    })
    const nw = page.locator('[data-widget="news"]')
    await focusPane(page, nw)
    const rows = nw.locator('.row')
    await expect(rows.nth(8)).toBeAttached()
    const top = () => nw.locator('.list').evaluate((e) => e.scrollTop)
    await keys(page, 'End')
    await expect.poll(top).toBeGreaterThan(50)
    const n = await rows.count()
    for (let i = n - 2; i >= 0; i--) {
      await keys(page, 'ArrowUp')
      await expect(rows.nth(i)).toHaveClass(/sel/)
      await expect.poll(() => covered(nw, '.day', 'x', '.row.sel'), `${i}`).toBeLessThanOrEqual(1)
    }
    await keys(page, 'End')
    await expect.poll(top).toBeGreaterThan(50)
    await keys(page, 'g', 'Shift+G')
    await expect(rows).toHaveCount(n)
    await expect.poll(top).toBe(0)
  })
})
