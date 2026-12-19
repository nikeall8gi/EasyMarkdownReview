<script lang="ts">
  /** ［基準］の横の「？」。押すと、基準の使い分けを図とユースケースで出す */
  import { tl, tk } from '../lib/i18n.svelte';

  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
  let pos = $state({ left: 0, top: 0 });

  const CASES: [string, string][] = [
    [tk('自分のブランチの変更だけ見たい'), tk('基準は main')],
    [tk('develop から分けたブランチ'), tk('基準は develop')],
    [tk('main の変更も含めて全部見たい'), tk('［このブランチのみ］を外す')],
    [tk('main そのものを見ている'), tk('基準と同じなので全部出る')],
  ];

  function toggle() {
    if (!open && btn) {
      const r = btn.getBoundingClientRect();
      // 下に収まらないときは、「？」の上に開く
      const H = 350;
      const top = r.bottom + 6 + H > window.innerHeight ? Math.max(8, r.top - 6 - H) : r.bottom + 6;
      pos = { left: Math.max(8, Math.min(r.left, window.innerWidth - 328)), top };
    }
    open = !open;
  }
</script>

<svelte:window
  onkeydown={(e) => { if (open && e.key === 'Escape') open = false; }}
  onpointerdown={(e) => { if (open && !(e.target as Element).closest('.basehelp-pop, .basehelp-btn')) open = false; }}
/>

<button bind:this={btn} class="basehelp-btn" type="button" aria-expanded={open} aria-label={tl('基準の使い分け')} title={tl('基準の使い分け')} onclick={toggle}>
  <!-- 一覧のアイコンより太く大きくして、欄の横で目に付くようにする -->
  <svg width="24" height="24" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="10" cy="10" r="8.2" />
    <path d="M7.4 7.8a2.6 2.6 0 0 1 5.2 0c0 1.8-2.6 1.9-2.6 3.8" />
    <path d="M10 14.4v.1" stroke-width="2.6" />
  </svg>
</button>

{#if open}
  <div class="basehelp-pop" role="dialog" aria-label={tl('基準の使い分け')} style="left:{pos.left}px;top:{pos.top}px">
    <div class="ttl">{tl('［基準］より先のコミットだけが出ます')}</div>
    <svg viewBox="0 0 300 78" width="100%" role="img" aria-label={tl('main と自分のブランチの図')}>
      <line x1="14" y1="20" x2="286" y2="20" class="ln" />
      <path d="M92 20 L120 58 L286 58" class="ln br" fill="none" />
      {#each [14, 53, 92] as x}<circle cx={x} cy="20" r="6" class="off" />{/each}
      {#each [150, 200, 250] as x}<circle cx={x} cy="58" r="6" class="on" />{/each}
      <text x="14" y="10" class="lbl">main（{tl('基準')}）</text>
      <text x="124" y="76" class="lbl">{tl('自分のブランチ')}</text>
      <text x="286" y="10" class="lbl end">○ {tl('出ない')}</text>
      <text x="286" y="76" class="lbl end hit">● {tl('出る')}</text>
    </svg>
    <ul>
      {#each CASES as [use, how]}
        <li><span class="use">{tl(use)}</span><span class="how">{tl(how)}</span></li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .basehelp-btn {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--fg1);
    cursor: pointer;
  }
  .basehelp-btn:hover,
  .basehelp-btn[aria-expanded='true'] {
    background: var(--bg-hover);
    color: var(--brand-fg);
  }
  .basehelp-pop {
    position: fixed;
    z-index: 60;
    width: 320px;
    padding: 12px 14px;
    background: var(--bg1);
    border: 1px solid var(--stroke2);
    border-radius: var(--radius-l);
    box-shadow: var(--shadow16);
    color: var(--fg1);
    font-size: 13px;
  }
  .ttl {
    font-weight: 600;
    margin-bottom: 6px;
  }
  .ln {
    stroke: var(--stroke3, var(--stroke2));
    stroke-width: 2;
  }
  .ln.br {
    stroke: var(--brand-stroke);
  }
  .off {
    fill: var(--bg1);
    stroke: var(--fg2);
    stroke-width: 2;
  }
  .on {
    fill: var(--brand-fg);
  }
  .lbl {
    font-size: 10px;
    fill: var(--fg2);
  }
  .lbl.end {
    text-anchor: end;
  }
  .lbl.hit {
    fill: var(--brand-fg);
  }
  ul {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  li {
    display: grid;
    gap: 1px;
    padding: 4px 8px;
    border-radius: var(--radius-s);
    background: var(--bg2);
  }
  .how {
    color: var(--brand-fg);
    font-size: 12px;
  }
</style>
