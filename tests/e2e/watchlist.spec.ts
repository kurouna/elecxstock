// ウォッチリスト・お気に入り（FR-W1〜W10, FR-FV1〜FV5）: 銘柄ジャンプからの★と追加・保有のタブ・ツールバー・★の色
import type { Locator, Page } from '@playwright/test'
import {
  expect,
  expectHeadsFit,
  expectSortScrollsToTop,
  focusPane,
  holdings,
  jump,
  keys,
  SCROLL_CODES,
  savedSort,
  tab,
  test,
  typeJump,
  watchlists,
} from './support'

async function iconButton(scope: Locator, name: string, tipText: RegExp) {
  const b = scope.getByRole('button', { name, exact: true })
  await expect(b).toBeVisible()
  await expect(b).toHaveAttribute('title', tipText)
  expect(((await b.textContent()) ?? '').replace(/[\s\d]/g, '').length).toBeLessThanOrEqual(1)
}

test.describe('銘柄ジャンプから入れる（FR-W4, FR-FV1）', () => {
  test('ジャンプの ☆（Ctrl+D）は閉じずに次のコードを待ち、ジャンプ後の Ctrl+D は表示中の銘柄を入れる', async ({ start }) => {
    const { page } = await start()
    await tab(page, 'triple') // 左の列にウォッチリストとスクリーナー、右にチャートを置くタブ
    // トリプル: ウォッチリスト（お気に入り）にフォーカス。ジャンプ → Ctrl+D でお気に入りに入れる（コマンドバーは開いたまま）
    await expect(page.locator('.pane.focused')).toHaveAttribute('data-widget', 'watchlist')
    await typeJump(page, '7203', 'トヨタ')
    const pal = page.locator('.dialog.jump')
    await keys(page, 'Control+d')
    // ☆ のあとはコードが空になり、閉じずに次のコードを待つ
    await expect(pal).toContainText('続けて次のコード')
    await typeJump(page, '7203')
    await expect(pal.getByRole('button', { name: 'お気に入りから外す' }).first()).toBeVisible()
    await keys(page, 'Enter')
    await expect(pal).toHaveCount(0)
    // 別の銘柄にジャンプしてから Ctrl+D: 前の行（7203）を外さずに、表示中の銘柄を入れる
    await jump(page, '8001', '伊藤忠')
    await keys(page, 'Control+d')
    await expect(page.locator('.toasts')).toContainText('伊藤忠')
    const wl = page.locator('[data-pane-id]').first()
    await expect(wl).toContainText('7203')
    await expect(wl).toContainText('8001')
  })

  test('高配当のリストにフォーカスして Ctrl+Enter でそのリストに足す', async ({ start }) => {
    const { page } = await start()
    await tab(page, 'income')
    await expect(page.locator('.pane.focused')).toHaveAttribute('data-widget', 'watchlist')
    await typeJump(page, '8058')
    await expect(page.locator('.dialog.jump')).toContainText('高配当 に追加')
    await keys(page, 'Control+Enter')
    await expect(page.locator('[data-pane-id]').first()).toContainText('8058')
  })
})

test.describe('銘柄ジャンプの閉じ方（FR-W4）', () => {
  test('銘柄ジャンプは外をクリックすると閉じる', async ({ start }) => {
    const { page } = await start()
    await keys(page, 'Digit8', 'Digit0')
    await expect(page.locator('.dialog.jump')).toBeVisible()
    await page.mouse.click(1200, 300)
    await expect(page.locator('.dialog.jump')).toHaveCount(0)
  })
})

test.describe('保有のタブ（FR-W10）', () => {
  test('保有が無いときは、取り込み方を案内する', async ({ start }) => {
    const { page } = await start()
    await tab(page, 'triple') // 左の列にウォッチリストとスクリーナー、右にチャートを置くタブ
    const wl = page.locator('[data-widget="watchlist"]').first()
    await wl.getByRole('tab', { name: /保有/ }).click()
    await expect(wl).toContainText('保有タブ（Ctrl+Shift+7）')
  })

  test('保有の銘柄が 1 行ずつ並び、めくるとチャートが追従し、外す・並べ替えはできない', async ({ start }) => {
    const { page } = await start({
      user: {
        holdings: holdings([
          { code: '8058', account: 'nisa_growth', quantity: 100, avgCost: 3500 },
          { code: '7203', quantity: 200, avgCost: 2500 },
          { code: '7203', account: 'nisa_growth', quantity: 100, avgCost: 2600 },
        ]),
      },
    })
    await tab(page, 'triple') // 左の列にウォッチリストとスクリーナー、右にチャートを置くタブ
    const wl = page.locator('[data-widget="watchlist"]').first()
    const holdTab = wl.getByRole('tab', { name: /保有/ })
    await holdTab.click()
    await expect(holdTab).toHaveAttribute('aria-selected', 'true')
    // 同じ銘柄を 2 つの口座で持っていても 1 行
    await expect(wl.locator('tbody tr')).toHaveCount(2)
    await expect(wl.locator('tbody')).toContainText('7203')
    await expect(wl.locator('tbody')).toContainText('8058')
    await expect(holdTab).toContainText('2')

    // ↓ でめくるとチャートが追従する
    await wl.locator('tbody tr').first().click()
    await keys(page, 'ArrowDown')
    await expect(page.locator('[data-widget="chart"]').first()).toContainText('8058')
    // Delete で外そうとしても外れず、理由を知らせる
    await keys(page, 'Delete')
    await expect(page.locator('.toasts')).toContainText('「保有」のタブは保有の記録から作る')
    await expect(wl.locator('tbody tr')).toHaveCount(2)
    // Ctrl+PgDn でほかのリストへ移れる
    await keys(page, 'Control+PageDown')
    await expect(holdTab).toHaveAttribute('aria-selected', 'false')
  })
})

test.describe('ツールバーと★の色（FR-V13, FR-V8, FR-FV1）', () => {
  test('★だけ表示・列はアイコンのボタンで、説明はツールチップに入れる', async ({ start }) => {
    const { page } = await start()
    await tab(page, 'triple') // 左の列にウォッチリストとスクリーナー、右にチャートを置くタブ
    const wl = page.locator('[data-widget="watchlist"]').first()
    await expect(wl.locator('.filter')).not.toContainText('Ctrl+Shift+F')
    await iconButton(wl, '★のみ表示', /Ctrl\+Shift\+F/)
    await iconButton(wl, '列を選ぶ', /Ctrl\+Shift\+C/)
  })

  test('ライトテーマでも★の入っている・いないの色がはっきり違う', async ({ start }) => {
    const { page } = await start({ settings: { theme: 'light' } })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const colors = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement)
      return [s.getPropertyValue('--star-off').trim(), s.getPropertyValue('--star-on').trim()]
    })
    expect(colors[0]).not.toBe(colors[1])
  })
})

test.describe('見出しの並べ替え（FR-W11）', () => {
  test('コードと銘柄名は、S でも見出しのクリックでも、昇順 → 降順 → 解除（登録した順）', async ({ start }) => {
    const { page } = await start({ user: { watchlists: watchlists({ favorites: ['8058', '7203', '8306'] }) } })
    await tab(page, 'triple')
    const wl = page.locator('[data-widget="watchlist"]').first()
    await focusPane(page, wl)
    const codes = wl.locator('tbody tr td:nth-child(2)')
    const names = wl.locator('tbody tr td:nth-child(3)')
    const own = ['8058', '7203', '8306']
    await expect(codes).toHaveText(own)
    const head = (name: string) => wl.locator('thead th').filter({ hasText: name })

    await keys(page, 'ArrowLeft', 'ArrowLeft', 's') // 最初に選んでいるのは終値の列
    await expect(head('コード')).toContainText('▲')
    await expect(codes).toHaveText(['7203', '8058', '8306'])
    await keys(page, 's')
    await expect(head('コード')).toContainText('▼')
    await expect(codes).toHaveText(['8306', '8058', '7203'])
    await keys(page, 's')
    await expect(codes).toHaveText(own)

    await head('銘柄名').click()
    await expect(head('銘柄名')).toContainText('▲')
    const asc = await names.allTextContents()
    expect(asc).toEqual([...asc].sort())
    await head('銘柄名').click()
    await expect(head('銘柄名')).toContainText('▼')
    await expect(names).toHaveText([...asc].reverse())
    await head('銘柄名').click()
    await expect(codes).toHaveText(own)
  })

  for (const lang of ['ja', 'en'] as const)
    test(`並べ替えの矢印は、狭い列でも必ず見える（${lang}）。並べ替えは再起動しても残る`, async ({ start }) => {
      const { app, page, userData } = await start({ lang, user: { watchlists: watchlists({ favorites: ['8058', '7203', '8306'] }) } })
      await tab(page, 'triple', lang)
      const wl = (p: Page) => p.locator('[data-widget="watchlist"]').first()
      await expect(wl(page).locator('tbody tr')).toHaveCount(3)
      await expectHeadsFit(wl(page), ['コード', '銘柄名', 'Code', 'Name'])
      const head = (p: Page) => wl(p).locator('thead th').nth(1)
      await head(page).click()
      await expect(head(page)).toContainText('▲')
      await savedSort(userData, 'watchlist', { k: 'code', dir: 1 })
      await app.close()
      const again = await start({ lang, userData })
      await tab(again.page, 'triple', lang)
      await expect(head(again.page)).toContainText('▲')
      await expect(wl(again.page).locator('tbody td.code')).toHaveText(['7203', '8058', '8306'])
    })

  test('並べ替えている間は Alt+↑↓ で動かず、解除すると動く。★のみ表示・保有のタブでも並べ替わる', async ({ start }) => {
    const { page } = await start({
      user: {
        watchlists: watchlists({ favorites: ['8306', '7203'], income: ['8306', '8058', '7203'] }),
        holdings: holdings([
          { code: '8058', quantity: 1, avgCost: 1 },
          { code: '2914', quantity: 1, avgCost: 1 },
        ]),
      },
    })
    await tab(page, 'triple')
    const wl = page.locator('[data-widget="watchlist"]').first()
    await focusPane(page, wl)
    const codes = wl.locator('tbody td.code')
    await wl.getByRole('tab', { name: /高配当/ }).click()
    await expect(codes).toHaveText(['8306', '8058', '7203'])
    await keys(page, 'ArrowLeft', 'ArrowLeft', 's')
    await expect(codes).toHaveText(['7203', '8058', '8306'])
    await keys(page, 'Alt+ArrowDown')
    await keys(page, 'Control+Shift+F') // ★のみ表示
    await expect(codes).toHaveText(['7203', '8306'])
    await keys(page, 's')
    await expect(codes).toHaveText(['8306', '7203'])
    await keys(page, 'Control+Shift+F', 's') // 解除。並べ替えている間の Alt+↓ は効いていない
    await expect(codes).toHaveText(['8306', '8058', '7203'])
    await keys(page, 'Alt+ArrowDown')
    await expect(codes).toHaveText(['8058', '8306', '7203'])
    // 保有のタブ（FR-W10）: 解除した並びはコードの順
    await wl.getByRole('tab', { name: /保有/ }).click()
    await expect(codes).toHaveText(['2914', '8058'])
    await keys(page, 's', 's')
    await expect(codes).toHaveText(['8058', '2914'])
    await keys(page, 's')
    await expect(codes).toHaveText(['2914', '8058'])
  })

  test('下へスクロールしてから並べ替えると先頭に戻り、Home で戻っても選んだ行が見出しに隠れない', async ({ start }) => {
    const { page } = await start({ user: { watchlists: watchlists({ favorites: SCROLL_CODES }) } })
    await page.setViewportSize({ width: 1200, height: 560 })
    await tab(page, 'triple')
    await expectSortScrollsToTop(page, page.locator('[data-widget="watchlist"]').first())
  })
})
