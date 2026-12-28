// アクションの別名（i18n の actAlias.<id>）で、コマンドバーと F1 の一覧の両方から見つかるか（FR-KB1・FR-KB7・FR-KB9。L4）
import { afterEach, describe, expect, it } from 'vitest'
import { matchText } from '../../../src/shared/match'
import { stubWindow } from '../../support/window'

stubWindow()
const { app } = await import('../../../src/renderer/stores/app.svelte')
const { ACTIONS, actionAliases, keyOf } = await import('../../../src/renderer/lib/commands')
const { filterShortcuts, SHORTCUTS } = await import('../../../src/renderer/lib/shortcuts')

const lang = app.settings.lang
afterEach(() => {
  app.settings.lang = lang
})

const inPalette = (q: string) => ACTIONS.filter((a) => matchText(q, a.label(), actionAliases(a.id))).map((a) => a.id)
const inHelp = (q: string) =>
  filterShortcuts(SHORTCUTS, { q, combo: '', lang: app.settings.lang, keyOf: (id) => keyOf(id) }).map((x) => x.row.act)

describe('アクションの別名（FR-KB1・FR-KB7・FR-KB9）', () => {
  it.each([
    ['ja', '追加', ['split', 'splitDown']],
    ['ja', 'ペインを追加', ['split', 'splitDown']],
    ['ja', 'ペイン 追加', ['split', 'splitDown']],
    ['ja', '新しいペイン', ['split', 'splitDown']],
    ['ja', 'ペインを増やす', ['split', 'splitDown']],
    ['en', 'add pane', ['split', 'splitDown']],
    ['en', 'new pane', ['split', 'splitDown']],
    ['ja', '更新', ['refetch']],
    ['ja', '再取得', ['refetch']],
    ['en', 'reload', ['refetch']],
    ['ja', 'ヘルプ', ['help']],
    ['ja', '★', ['fav']],
    ['ja', 'マルチモニタ', ['newWindow']],
    ['ja', 'ズーム', ['zoomIn', 'zoomOut', 'zoomReset']],
    ['ja', '倍率', ['zoomIn', 'zoomOut', 'zoomReset']],
    ['en', 'zoom', ['zoomIn', 'zoomOut', 'zoomReset']],
    ['ja', '金額を隠す', ['privacy']],
  ] as const)('%s「%s」で、コマンドバーでも F1 の一覧でも見つかる', (l, q, ids) => {
    app.settings.lang = l
    expect(inPalette(q), 'コマンドバー').toEqual(expect.arrayContaining([...ids]))
    expect(inHelp(q), 'F1').toEqual(expect.arrayContaining([...ids]))
  })
})
