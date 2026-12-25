<script lang="ts">
// 持った期間ごとの結果（docs/design-value-band.md §3.3。FR-I12）: 過去のどの月に買っても 1・3・5 年持っていたらどうだったかの実績の分布。
// 読むだけの表（キーは無い）。棒は欄の左端・数字は右寄せ。棒の左右の余白は両端の文字の幅を測って決める（3 桁の % がはみ出さないように）
import type { HoldReturns } from '@shared/holdReturns'
import { retCls, retText, sgn } from '../../../lib/format'
import { hrAxis, hrBar, hrPad, isRef, worstLine } from '../../../lib/holdBars'
import { t } from '../../../stores/app.svelte'

let { data }: { data: HoldReturns } = $props()
const pct = (v: number) => retText(v * 100)
const tone = (v: number) => retCls(v * 100)
const lab = (v: number) => sgn(v * 100, 0, '%')
const axis = $derived(hrAxis(data.rows))
/**
 * 両端の文字の幅（描くときに 1 回測る。表示倍率に関係しない px）。描く文字（.lab: --fs-0 の等幅）と同じ字体で測る
 * （欄の字体（本文の 11px）で測ると、余白が文字より 20px ほど広くなり、棒が細くなった）
 */
let ctx: CanvasRenderingContext2D | null = null
const labFont = () => {
  const cs = getComputedStyle(document.documentElement)
  return `400 ${cs.getPropertyValue('--fs-0').trim() || '10px'} ${cs.getPropertyValue('--mono').trim() || 'monospace'}`
}
const pad = $derived.by(() => {
  if (typeof document === 'undefined') return 40
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return 40
  ctx.font = labFont()
  return hrPad(data.rows.flatMap((r) => [lab(r.p10), lab(r.p90)]).map((s) => ctx!.measureText(s).width))
})
let widths = $state<number[]>([])
</script>

<div class="hr-h"><span class="num">{t('si.hr.range', { from: data.from, to: data.to })}</span><span>{t('si.hr.basis')}</span><span class="hr-only">{t('si.hr.only')}</span></div>
  <div class="hr-t">
    <span class="th l">{t('si.hr.col.period')}</span><span class="th">{t('si.hr.col.win')}</span><span class="th">{t('si.hr.col.mid')}</span><span class="th l">{t('si.hr.col.range')}</span>
    {#each data.rows as r, i (r.months)}
      {const ref = $derived(isRef(r))}
      <div class="c per" data-months={r.months}>
        <div>{t('si.hr.years', { n: r.months / 12 })}{#if ref}<span class="hr-ref" title={t('si.hr.refNote', { n: r.spans })}>{t('si.hr.ref')}</span>{/if}</div>
        <small class="num">{t('si.hr.until', { m: r.last })}</small>
      </div>
      <div class={['c r num', { dim: ref }]}>{r.win}/{r.n}</div>
      <div class="c r num {tone(r.p50)}">{pct(r.p50)}<small>{t('si.hr.perYear')}</small></div>
      <div class="c">
        <div class="hr-bar" bind:clientWidth={widths[i]}>
          {#if widths[i]}
            {const b = $derived(hrBar(r, axis, widths[i], pad))}
            <svg viewBox={`0 0 ${widths[i]} 22`} aria-hidden="true" data-pad={pad}>
              <line class="zero" x1={b.zero} x2={b.zero} y1="1" y2="21" />
              <rect class="rng" x={b.lo} y="6" width={Math.max(2, b.hi - b.lo)} height="10" rx="1" />
              <line class="mid" x1={b.mid} x2={b.mid} y1="3" y2="19" />
              {#if b.topix != null}<rect class="tpx" x={b.topix - 3.5} y="-1.5" width="7" height="7" transform={`rotate(45 ${b.topix} 2)`} />{/if}
              <text class="lab" x={b.lo - 4} y="14" text-anchor="end">{lab(r.p10)}</text>
              <text class="lab" x={b.hi + 4} y="14">{lab(r.p90)}</text>
            </svg>
          {/if}
        </div>
        <div class="hr-txt num">{t('si.hr.span', { lo: lab(r.p10), hi: lab(r.p90) })}</div>
      </div>
    {/each}
  </div>
  <div class="hr-lg">
    <span><i class="lg-rng"></i>{t('si.hr.lRange')}</span><span><i class="lg-mid"></i>{t('si.hr.lMid')}</span><span><i class="lg-tpx"></i>{t('si.hr.lTopix')}</span><span>┆ 0%</span>
  </div>
  <div class="hr-worst" data-testid="si-hold-worst">
    <div class="hr-wt">{t('si.hr.worst')}</div>
    <!-- 3 行を 1 つの grid に置き、列（同じ月の TOPIX など）の位置を行どうしでそろえる -->
    <div class="hr-wg">
    {#each data.rows as r (r.months)}
      {const w = $derived(worstLine(r))}
      <div class="hr-wr">
        <span>{t('si.hr.years', { n: w.years })}</span>
        <span>{t('si.hr.worstAt', { m: w.start })} <b class="num {tone(w.main)}">{pct(w.main)}{#if w.perYear}<small>{t('si.hr.perYear')}</small>{/if}</b>{#if w.total != null}<span class="muted">{t('si.hr.worstTotal', { n: w.years, p: pct(w.total) })}</span>{/if}</span>
        <span class="hr-tp">{#if w.topix != null}{t('si.hr.topix', { p: `${pct(w.topix)}${w.perYear ? t('si.hr.perYear') : ''}` })}{/if}</span>
      </div>
    {/each}
    </div>
  </div>
  <!-- 読み方は title だけでなくカードの中にも書く（キーボードでも読める。FR-KB4） -->
  <div class="hr-foot" data-testid="si-hold-foot">{t('si.hr.foot')}</div>

<style>
  .hr-h {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    font-size: var(--fs-1);
    color: var(--text-3);
    margin: -2px 0 6px;
  }
  .hr-only {
    color: var(--text-2);
  }
  /* 列の幅は固定（行ごとに数字の幅が違っても、棒の位置と数字の右端をそろえる） */
  .hr-t {
    display: grid;
    grid-template-columns: 116px 92px 74px minmax(0, 1fr);
    column-gap: 10px;
    align-items: center;
    font-size: var(--fs-1);
  }
  .th {
    color: var(--text-3);
    text-align: right;
    line-height: 1.3;
    align-self: end;
    padding-bottom: 2px;
  }
  .th.l {
    text-align: left;
  }
  .c {
    border-top: 1px solid var(--line-soft);
    padding: 4px 0;
    min-height: 36px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
  }
  .per {
    color: var(--text-2);
  }
  .per small {
    font-size: var(--fs-0);
    color: var(--text-3);
    white-space: nowrap;
  }
  .hr-ref {
    font-size: 9px;
    color: var(--warn);
    border: 1px solid color-mix(in srgb, var(--warn) 55%, transparent);
    border-radius: var(--radius);
    padding: 0 3px;
    margin-left: 4px;
  }
  .c.r {
    flex-direction: row;
    justify-content: flex-end;
    align-items: center;
    font-weight: 600;
    font-size: var(--fs-2);
    white-space: nowrap;
  }
  .c.r.dim {
    color: var(--text-3);
    font-weight: 400;
  }
  .c.r small,
  .hr-worst small {
    font-size: var(--fs-0);
    color: var(--text-3);
    font-weight: 400;
  }
  .hr-bar {
    position: relative;
    height: 22px;
  }
  .hr-bar svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .rng {
    fill: var(--line-strong);
  }
  .mid {
    stroke: var(--text);
    stroke-width: 2;
  }
  .zero {
    stroke: var(--text-3);
    stroke-dasharray: 2 2;
  }
  .tpx {
    fill: var(--text-2);
  }
  .lab {
    fill: var(--text-3);
    font: 400 var(--fs-0) var(--mono);
  }
  .hr-txt {
    display: none;
    text-align: right;
    color: var(--text-2);
    white-space: nowrap;
  }
  .hr-lg {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    font-size: var(--fs-0);
    color: var(--text-3);
    margin-top: 4px;
  }
  .hr-lg i {
    display: inline-block;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .lg-rng {
    width: 14px;
    height: 8px;
    background: var(--line-strong);
  }
  .lg-mid {
    width: 2px;
    height: 10px;
    background: var(--text);
  }
  .lg-tpx {
    width: 7px;
    height: 7px;
    background: var(--text-2);
    transform: rotate(45deg);
  }
  .hr-worst {
    margin-top: 6px;
    padding-top: 5px;
    border-top: 1px solid var(--line-soft);
    font-size: var(--fs-1);
    color: var(--text-2);
  }
  .hr-wt {
    color: var(--text-3);
    margin-bottom: 2px;
  }
  .hr-wg {
    display: grid;
    grid-template-columns: 40px max-content minmax(0, 1fr);
    column-gap: 10px;
    row-gap: 2px;
    align-items: baseline;
  }
  .hr-wr {
    display: contents;
  }
  .hr-wr b {
    font-weight: 600;
    font-size: var(--fs-2);
  }
  .hr-foot {
    margin-top: 6px;
    font-size: var(--fs-0);
    color: var(--text-3);
    line-height: 1.5;
  }
  .hr-tp {
    color: var(--text-3);
  }
  /* 狭いカード: 棒を省き範囲を数字で（棒の描く幅が 100px を切ると面・印・◆・0 の線が潰れるため） */
  @container hr (max-width: 519px) {
    .hr-bar,
    .hr-lg {
      display: none;
    }
    .hr-txt {
      display: block;
    }
    .hr-wg {
      grid-template-columns: 40px minmax(0, 1fr);
    }
    .hr-tp {
      grid-column: 2;
    }
  }
  @container hr (max-width: 419px) {
    .hr-t {
      grid-template-columns: 62px 64px 66px minmax(0, 1fr);
      column-gap: 6px;
    }
    .per small {
      display: none;
    }
  }
</style>
