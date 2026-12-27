<script lang="ts">
// 一覧の表（table.grid）の見出しの中身: 列の名前と並べ替えの向き。列が狭くても、省略するのは名前だけで、▲▼ は必ず見せる
let { label, dir, l = false }: { label: string; dir?: 1 | -1 | false; l?: boolean } = $props()
</script>

<span class={['sort-head', { l }]}><span class="nm">{label}</span>{#if dir}<span class="dir">{dir > 0 ? '▲' : '▼'}</span>{/if}</span>

<style>
  .sort-head {
    display: flex;
    gap: 3px;
    justify-content: flex-end;
  }
  .sort-head.l {
    justify-content: flex-start;
  }
  .nm {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dir {
    flex: none;
  }
</style>
