// 等幅（--mono）の中の日本語の字体（FR-V7）。Noto Sans Mono はラテンだけを同梱するので、「万」「億」「件」などは
// 同梱の Noto Sans JP で描く（日本語の字体の無い OS で □ にしない）。ただし Noto Sans JP は Noto Sans Mono より上下が高く、
// そのまま代わりに使うと、日本語を含む数字の行だけが 1px 高くなる（「−3.1万」と「−9,400」で要約の高さが変わり、カードが並び直す）。
// そこで同じ woff2 を別の名前で登録し、上下の高さを Noto Sans Mono にそろえる

/** 等幅の中で日本語を描く字体の名前（app.css の --mono が Noto Sans Mono の次に置く） */
export const MONO_JP = 'elecxstock Mono JP'

/** Noto Sans Mono の上下の高さ（em に対する %。hhea の ascender 1069・descender 293、unitsPerEm 1000） */
export const MONO_METRICS = { ascent: 106.9, descent: 29.3 } as const

/**
 * fontsource の Noto Sans JP の CSS（@font-face の並び。unicode-range で分割）を、等幅の中で使う別名の字体にする。
 * ファイルの URL はそのまま（同じ woff2 を読むので、配布物も読み込みも増えない）
 */
export function monoFallbackCss(css: string): string {
  return css.replace(
    /font-family:\s*['"]Noto Sans JP Variable['"];/g,
    `font-family: '${MONO_JP}'; ascent-override: ${MONO_METRICS.ascent}%; descent-override: ${MONO_METRICS.descent}%; line-gap-override: 0%;`,
  )
}
