<script lang="ts">
  import { tl } from '../lib/i18n.svelte';
  /** 設定画面の小さな図（文章の代わりに、選んだときの見た目を絵で示す） */
  let { name, w = 112, h = 64 }: { name: string; w?: number; h?: number } = $props();
</script>

<svg class="art" width={w} height={h} viewBox="0 0 112 64" aria-hidden="true">
  {#if name === 'theme-light' || name === 'theme-dark'}
    {@const dk = name === 'theme-dark'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill={dk ? '#202020' : '#ffffff'} stroke="var(--stroke1)" />
    <rect x="1" y="1" width="110" height="12" rx="6" fill={dk ? '#2c2c2c' : '#f3f3f3'} />
    <rect x="8" y="20" width="28" height="36" rx="3" fill={dk ? '#2c2c2c' : '#f5f5f5'} />
    {#each [22, 31, 40, 49] as y}<rect x="42" {y} width={y === 40 ? 40 : 60} height="4" rx="2" fill={dk ? '#5c5c5c' : '#d6d6d6'} />{/each}
  {:else if name === 'theme-system'}
    <clipPath id="sa-left"><rect x="0" y="0" width="56" height="64" /></clipPath>
    <rect x="1" y="1" width="110" height="62" rx="6" fill="#202020" stroke="var(--stroke1)" />
    <g clip-path="url(#sa-left)">
      <rect x="1" y="1" width="110" height="62" rx="6" fill="#ffffff" />
      <rect x="1" y="1" width="110" height="12" rx="6" fill="#f3f3f3" />
    </g>
    <rect x="56" y="1" width="55" height="12" fill="#2c2c2c" />
    {#each [22, 31, 40, 49] as y}<rect x="10" {y} width="40" height="4" rx="2" fill="#d6d6d6" /><rect x="62" {y} width="40" height="4" rx="2" fill="#5c5c5c" />{/each}
    <circle cx="56" cy="34" r="9" fill="var(--brand)" /><path d="M52 34h8M56 30v8" stroke="#fff" stroke-width="1.6" />
  {:else if name === 'view-text' || name === 'view-side' || name === 'view-inline'}
    {@const bottom = name !== 'view-text'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    {#each [0, 1] as c}
      {#each [8, 15, 22, ...(bottom ? [] : [29, 36, 43, 50])] as y, i}
        <rect x={8 + c * 50} {y} width={i === 1 ? 30 : 42} height="4" rx="1" fill={i === 1 ? '#fde68a' : 'var(--stroke2)'} />
      {/each}
    {/each}
    <line x1="56" y1="4" x2="56" y2={bottom ? 30 : 60} stroke="var(--stroke1)" />
    {#if bottom}
      <rect x="1" y="32" width="110" height="31" rx="0" fill="var(--bg2)" stroke="var(--stroke1)" />
      {#if name === 'view-side'}
        <line x1="56" y1="32" x2="56" y2="62" stroke="var(--stroke1)" />
        <rect x="8" y="40" width="40" height="5" rx="1" fill="var(--stroke1)" /><rect x="8" y="50" width="24" height="4" rx="1" fill="#e5484d" opacity=".7" />
        <rect x="62" y="40" width="40" height="5" rx="1" fill="var(--stroke1)" /><rect x="62" y="50" width="30" height="4" rx="1" fill="#e5484d" />
      {:else}
        <rect x="10" y="40" width="80" height="5" rx="1" fill="var(--stroke1)" />
        <rect x="10" y="50" width="26" height="4" rx="1" fill="#e5484d" /><line x1="40" y1="52" x2="66" y2="52" stroke="#e5484d" stroke-width="1.5" /><rect x="40" y="50" width="26" height="4" rx="1" fill="#e5484d" opacity=".3" />
      {/if}
    {/if}
  {:else if name === 'color-red' || name === 'color-redgreen'}
    {@const add = name === 'color-red' ? '#d13438' : '#107c10'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <text x="12" y="27" font-size="14" fill={add} text-decoration="underline">{tl('追加した字')}</text>
    <line x1="12" y1="30" x2="82" y2="30" stroke={add} stroke-width="1.6" />
    <text x="12" y="50" font-size="14" fill="#d13438">{tl('削除した字')}</text>
    <line x1="12" y1="45" x2="82" y2="45" stroke="#d13438" stroke-width="1.4" />
  {:else if name === 'mm-classic' || name === 'mm-neo'}
    {@const neo = name === 'mm-neo'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    {#if neo}<rect x="10" y="22" width="34" height="22" rx="8" fill="#000" opacity=".12" transform="translate(2 2)" /><rect x="66" y="22" width="34" height="22" rx="8" fill="#000" opacity=".12" transform="translate(2 2)" />{/if}
    <rect x="10" y="22" width="34" height="22" rx={neo ? 8 : 1} fill={neo ? 'var(--bg1)' : '#ececff'} stroke={neo ? 'var(--stroke1)' : '#9370db'} />
    <rect x="66" y="22" width="34" height="22" rx={neo ? 8 : 1} fill={neo ? 'var(--bg1)' : '#ececff'} stroke={neo ? 'var(--stroke1)' : '#9370db'} />
    <path d="M44 33h18" stroke="var(--fg3)" stroke-width="1.5" /><path d="M58 29l5 4-5 4" fill="none" stroke="var(--fg3)" stroke-width="1.5" />
    <text x="27" y="37" font-size="10" text-anchor="middle" fill="var(--fg1)">{tl('申請')}</text><text x="83" y="37" font-size="10" text-anchor="middle" fill="var(--fg1)">{tl('承認')}</text>
  {:else if name === 'mem-standard' || name === 'mem-large'}
    {@const big = name === 'mem-large'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <text x="10" y="22" font-size="12" font-weight="600" fill="var(--fg1)">{big ? tl('16GB 以上') : '8GB'}</text>
    <rect x="10" y="30" width="92" height="8" rx="4" fill="var(--stroke2)" /><rect x="10" y="30" width={big ? 92 : 30} height="8" rx="4" fill="var(--brand)" />
    <text x="10" y="54" font-size="10" fill="var(--fg3)">{big ? tl('256MB まで') : tl('64MB まで')}</text>
  {:else if name === 'wrap'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="10" y="12" width="88" height="5" rx="1" fill="var(--fg3)" opacity=".6" />
    <rect x="10" y="22" width="52" height="5" rx="1" fill="var(--fg3)" opacity=".6" /><path d="M102 14v8h-6" fill="none" stroke="var(--brand)" stroke-width="1.5" /><path d="M98 19l-3 3 3 3" fill="none" stroke="var(--brand)" stroke-width="1.5" />
    <rect x="10" y="36" width="88" height="5" rx="1" fill="var(--fg3)" opacity=".6" /><rect x="10" y="46" width="30" height="5" rx="1" fill="var(--fg3)" opacity=".6" />
  {:else if name === 'breaks'}
    <rect x="1" y="1" width="50" height="62" rx="6" fill="var(--bg2)" stroke="var(--stroke1)" />
    <text x="8" y="26" font-size="10" fill="var(--fg2)">{tl('あいう↵')}</text><text x="8" y="42" font-size="10" fill="var(--fg2)">{tl('えお')}</text>
    <path d="M54 32h6" stroke="var(--fg3)" stroke-width="1.5" /><path d="M58 29l3 3-3 3" fill="none" stroke="var(--fg3)" stroke-width="1.5" />
    <rect x="63" y="1" width="48" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <text x="70" y="26" font-size="10" fill="var(--fg1)">{tl('あいう')}</text><text x="70" y="42" font-size="10" fill="var(--fg1)">{tl('えお')}</text>
  {:else if name === 'autofix'}
    <rect x="1" y="1" width="50" height="62" rx="6" fill="var(--bg2)" stroke="var(--stroke1)" />
    <text x="7" y="24" font-size="9" fill="var(--fg2)">graph TD</text><text x="7" y="40" font-size="9" fill="#d13438">A--&gt;&gt;B</text>
    <path d="M54 32h6" stroke="var(--fg3)" stroke-width="1.5" /><path d="M58 29l3 3-3 3" fill="none" stroke="var(--fg3)" stroke-width="1.5" />
    <rect x="63" y="1" width="48" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="72" y="10" width="30" height="13" rx="2" fill="#ececff" stroke="#9370db" /><rect x="72" y="41" width="30" height="13" rx="2" fill="#ececff" stroke="#9370db" />
    <path d="M87 23v15" stroke="var(--fg3)" /><path d="M84 35l3 4 3-4" fill="none" stroke="var(--fg3)" />
  {:else if name === 'sync'}
    <!-- 左：ソース、右：プレビュー。同じ箇所（帯）を両方に表示 -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="2" y="27" width="108" height="12" fill="var(--brand)" opacity=".14" />
    {#each [8, 16, 24, 30, 36, 44, 52] as y, i}<text x="6" y={y + 3.5} font-size="5" fill="var(--fg3)">{i + 1}</text><rect x="13" {y} width={i % 3 === 1 ? 26 : 36} height="3.5" rx="1" fill={i === 0 ? '#9a6700' : 'var(--stroke1)'} />{/each}
    <line x1="56" y1="4" x2="56" y2="60" stroke="var(--stroke1)" />
    <rect x="62" y="7" width="34" height="6" rx="1" fill="var(--fg2)" />
    {#each [18, 24, 30, 36, 46, 52] as y, i}<rect x="62" {y} width={i % 2 ? 30 : 44} height="3.5" rx="1" fill="var(--stroke1)" />{/each}
    <path d="M50 33h12" stroke="var(--brand)" stroke-width="1.6" /><path d="M53 30l-3 3 3 3M59 30l3 3-3 3" fill="none" stroke="var(--brand)" stroke-width="1.6" />
  {:else if name === 'ctxmenu'}
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="10" width="14" height="17" rx="2" fill="var(--bg2)" stroke="var(--fg3)" /><text x="10" y="40" font-size="8" fill="var(--fg3)">.md</text>
    <rect x="30" y="6" width="76" height="52" rx="4" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [tl('左側として選択'), tl('比較'), tl('プレビュー')] as t, i}<text x="38" y={22 + i * 14} font-size="9.5" fill={i === 1 ? 'var(--brand)' : 'var(--fg1)'}>{t}</text>{/each}
  {:else if name === 'git-list'}
    <!-- 一覧（ブランチ・フォルダ）もファイルの中身も Git で受け取る -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="8" width="46" height="36" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [15, 23, 31] as y, i}<rect x="13" {y} width="5" height="5" rx="1" fill="var(--brand)" opacity=".7" /><rect x="21" y={y + 1} width={i === 1 ? 20 : 27} height="3" rx="1" fill="var(--stroke2)" />{/each}
    <circle cx="51" cy="44" r="8" fill="#107c10" /><path d="M47 44l3 3 5-6" fill="none" stroke="#fff" stroke-width="1.8" />
    <path d="M70 10h16l8 8v26H70z" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [22, 29, 36] as y}<rect x="75" {y} width="14" height="3" rx="1" fill="var(--stroke2)" />{/each}
    <circle cx="94" cy="44" r="8" fill="#107c10" /><path d="M90 44l3 3 5-6" fill="none" stroke="#fff" stroke-width="1.8" />
    <text x="12" y="58" font-size="8" fill="var(--fg2)">{tl('一覧')}</text><text x="70" y="58" font-size="8" fill="var(--fg2)">{tl('中身')}</text>
  {:else if name === 'parallel'}
    <!-- PC から GitLab へ同時に送る要求の数（1〜3 本） -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="14" width="22" height="16" rx="2" fill="var(--bg2)" stroke="var(--fg3)" /><path d="M14 34h10" stroke="var(--fg3)" stroke-width="1.6" />
    <text x="12" y="50" font-size="8" fill="var(--fg2)">PC</text>
    {#each [14, 22, 30] as y, i}<path d="M36 {y}h34" stroke={i === 2 ? 'var(--stroke2)' : 'var(--brand)'} stroke-width="1.8" stroke-dasharray={i === 2 ? '3 2' : undefined} /><path d="M67 {y - 3}l4 3-4 3" fill="none" stroke={i === 2 ? 'var(--stroke2)' : 'var(--brand)'} stroke-width="1.6" />{/each}
    <path d="M80 22l9-7 9 7v12H80z" fill="#fc6d26" opacity=".85" /><text x="76" y="50" font-size="8" fill="var(--fg2)">GitLab</text>
    <text x="38" y="46" font-size="8" fill="var(--fg2)">{tl('1〜3 本')}</text>
  {:else if name === 'cores'}
    <!-- CPU の Core のうち、同時に使う数（既定 4） -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="30" y="8" width="52" height="40" rx="4" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [0, 1, 2, 3, 4, 5, 6, 7] as i}<rect x={35 + (i % 4) * 11.5} y={13 + Math.floor(i / 4) * 16} width="9" height="13" rx="2" fill={i < 4 ? 'var(--brand)' : 'var(--stroke2)'} opacity={i < 4 ? 0.85 : 1} />{/each}
    <text x="56" y="58" font-size="8" text-anchor="middle" fill="var(--fg2)">{tl('4 Core を使用')}</text>
  {:else if name === 'prefetch'}
    <!-- MR の変更ファイルを上から順に先に受け取る -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="8" width="60" height="44" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [14, 23, 32, 41] as y, i}<rect x="13" {y} width="36" height="5" rx="1" fill="var(--stroke2)" />{#if i < 2}<circle cx="59" cy={y + 2.5} r="3.5" fill="#107c10" />{:else if i === 2}<circle cx="59" cy={y + 2.5} r="3.5" fill="none" stroke="var(--brand)" stroke-width="1.5" stroke-dasharray="4 2" />{/if}{/each}
    <path d="M86 12v30M81 37l5 6 5-6" fill="none" stroke="var(--brand)" stroke-width="1.8" />
    <text x="76" y="58" font-size="8" fill="var(--fg2)">{tl('順に')}</text>
  {:else if name === 'mr-diff-end'}
    <!-- 最後の差分から Alt+↓：次のファイルの最初の差分へ（Alt+↑ は前のファイルの最後の差分へ） -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="8" width="40" height="48" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    <rect x="64" y="8" width="40" height="48" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [16, 28, 40] as y, i (y)}<rect x="13" {y} width="30" height="6" rx="1" fill={i === 2 ? 'var(--brand)' : 'var(--stroke2)'} />{/each}
    <rect x="69" y="16" width="30" height="6" rx="1" fill="var(--brand)" />
    {#each [28, 40] as y (y)}<rect x="69" {y} width="30" height="6" rx="1" fill="var(--stroke2)" />{/each}
    <path d="M45 43h8a4 4 0 0 0 4-4V23a4 4 0 0 1 4-4h5M62 15l4 4-4 4" fill="none" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    <text x="56" y="60" font-size="7" text-anchor="middle" fill="var(--fg2)">Alt+↓ / Alt+↑</text>
  {:else if name === 'commit-note'}
    <!-- MR の一覧：ファイルの列と、最後に変えたコミットの列 -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="6" y="8" width="22" height="4" rx="1" fill="var(--fg2)" />
    <rect x="56" y="8" width="24" height="4" rx="1" fill="var(--fg2)" />
    <line x1="52" y1="6" x2="52" y2="58" stroke="var(--stroke2)" />
    <line x1="6" y1="16" x2="106" y2="16" stroke="var(--stroke2)" />
    {#each [22, 34, 46] as y, i (y)}
      <rect x="6" y={y} width={[38, 30, 42][i]} height="4" rx="1" fill="var(--fg3)" />
      <rect x="56" y={y} width={[44, 36, 40][i]} height="4" rx="1" fill="var(--fg4)" opacity="0.7" />
    {/each}
  {:else if name === 'git-codelens'}
    <!-- 変わった所の上に、コミットの印と件名。左（旧）と右（新）の両方に出て、行がそろう -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <line x1="56" y1="6" x2="56" y2="58" stroke="var(--stroke1)" />
    {#each [0, 51] as dx (dx)}
      <rect x={9 + dx} y="8" width="30" height="4" rx="1" fill="var(--stroke2)" />
      <g transform="translate({dx} 0)" fill="none" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round"><circle cx="10" cy="21" r="2" /><path d="M5 21h3M12 21h3" /></g>
      <rect x={18 + dx} y="19" width="28" height="4" rx="1" fill="var(--fg3)" opacity="0.7" />
      <rect x={5 + dx} y="28" width="49" height="9" rx="1" fill="var(--diff-line, #fff4ce)" />
      <rect x={8 + dx} y="30.5" width="30" height="4" rx="1" fill="var(--fg2)" />
      <rect x={5 + dx} y="39" width="49" height="9" rx="1" fill="var(--diff-line, #fff4ce)" />
      <rect x={8 + dx} y="41.5" width="22" height="4" rx="1" fill="var(--fg2)" />
      <rect x={9 + dx} y="53" width="34" height="4" rx="1" fill="var(--stroke2)" />
    {/each}
  {:else if name === 'git-old-depth'}
    <!-- コミットの並び（右が新しい）。左の件名は、括弧の中（過去 n コミット）だけさかのぼる -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <line x1="10" y1="38" x2="102" y2="38" stroke="var(--stroke2)" stroke-width="1.5" />
    {#each [16, 30, 44, 58, 72, 86, 100] as x, i (x)}
      <circle cx={x} cy="38" r="3.2" fill="var(--bg1)" stroke={i >= 3 ? 'var(--brand)' : 'var(--fg4)'} stroke-width="1.4" />
    {/each}
    <path d="M40 26v-6h64v6" fill="none" stroke="var(--brand)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    <rect x="56" y="13" width="32" height="4" rx="1" fill="var(--brand)" opacity="0.7" />
    <rect x="10" y="50" width="28" height="4" rx="1" fill="var(--stroke2)" />
    <rect x="70" y="50" width="32" height="4" rx="1" fill="var(--fg3)" opacity="0.7" />
  {:else if name === 'inline-blame'}
    <!-- カーソルのある行の行末に件名 -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="9" y="12" width="52" height="4" rx="1" fill="var(--stroke2)" />
    <rect x="9" y="29" width="34" height="4" rx="1" fill="var(--fg2)" />
    <line x1="44" y1="27.5" x2="44" y2="34.5" stroke="var(--fg1)" stroke-width="1" />
    <rect x="52" y="29.5" width="48" height="3" rx="1" fill="var(--fg4)" opacity="0.8" />
    <rect x="9" y="46" width="60" height="4" rx="1" fill="var(--stroke2)" />
  {:else if name === 'cursor-frame'}
    <!-- カーソルのある行を灰色の枠で囲む -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="9" y="12" width="52" height="4" rx="1" fill="var(--stroke2)" />
    <rect x="5" y="25" width="102" height="12" rx="2" fill="none" stroke="var(--stroke-accessible)" stroke-width="1.2" />
    <rect x="9" y="29" width="34" height="4" rx="1" fill="var(--fg2)" />
    <line x1="44" y1="27.5" x2="44" y2="34.5" stroke="var(--fg1)" stroke-width="1" />
    <rect x="52" y="29.5" width="40" height="3" rx="1" fill="var(--fg4)" opacity="0.6" />
    <rect x="9" y="46" width="60" height="4" rx="1" fill="var(--stroke2)" />
  {:else if name === 'language'}
    <!-- 同じ画面を日本語と英語で -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="8" y="12" width="38" height="40" rx="4" fill="var(--bg2)" stroke="var(--stroke1)" /><text x="27" y="38" font-size="16" text-anchor="middle" fill="var(--fg1)">あ</text>
    <path d="M50 28h12M58 24l4 4-4 4M62 36H50M54 32l-4 4 4 4" fill="none" stroke="var(--brand)" stroke-width="1.6" />
    <rect x="66" y="12" width="38" height="40" rx="4" fill="var(--bg2)" stroke="var(--brand)" /><text x="85" y="38" font-size="16" text-anchor="middle" fill="var(--fg1)">A</text>
  {:else if name === 'gitlab-cache'}
    <!-- GitLab の一覧を PC に保存して、次は通信せずに開く -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <path d="M12 18l8-6 8 6v10H12z" fill="#fc6d26" opacity=".85" /><text x="8" y="44" font-size="8" fill="var(--fg2)">GitLab</text>
    <path d="M34 24h16" stroke="var(--stroke1)" stroke-dasharray="3 2" stroke-width="1.5" /><path d="M47 20l4 4-4 4" fill="none" stroke="var(--stroke1)" stroke-width="1.5" />
    <rect x="56" y="12" width="44" height="30" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    {#each [18, 25, 32] as y}<rect x="61" {y} width="34" height="3" rx="1" fill="var(--stroke2)" />{/each}
    <circle cx="96" cy="44" r="8" fill="#107c10" /><path d="M92 44l3 3 5-6" fill="none" stroke="#fff" stroke-width="1.8" />
    <text x="58" y="56" font-size="8" fill="var(--fg2)">{tl('PC に保存')}</text>
  {:else if name === 'patch-rename'}
    <!-- 削除と追加 → 名前の変更 1 つ -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <path d="M10 14h22l6 6v28H10z" fill="var(--bg2)" stroke="var(--stroke1)" /><text x="13" y="58" font-size="8" fill="var(--fg2)">{tl('旧.md')}</text>
    <path d="M74 14h22l6 6v28H74z" fill="var(--bg2)" stroke="var(--brand)" /><text x="77" y="58" font-size="8" fill="var(--fg2)">{tl('新.md')}</text>
    {#each [24, 31, 38] as y}<rect x="14" {y} width="18" height="3" rx="1" fill="var(--stroke1)" /><rect x="78" {y} width={y === 31 ? 12 : 18} height="3" rx="1" fill={y === 31 ? '#d13438' : 'var(--stroke1)'} />{/each}
    <path d="M44 31h22" stroke="var(--brand)" stroke-width="1.8" /><path d="M62 27l5 4-5 4" fill="none" stroke="var(--brand)" stroke-width="1.8" />
    <text x="55" y="24" font-size="8" text-anchor="middle" font-weight="600" fill="var(--brand)">rename</text>
  {:else if name === 'patch-binary'}
    <!-- 画像 → GIT binary patch の行 -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    <rect x="10" y="16" width="30" height="30" rx="3" fill="var(--bg2)" stroke="var(--stroke1)" />
    <circle cx="19" cy="25" r="3" fill="#e0b400" /><path d="M12 43l9-10 6 6 4-4 8 8z" fill="#4caf2e" />
    <path d="M44 31h10" stroke="var(--fg3)" stroke-width="1.5" /><path d="M51 27l4 4-4 4" fill="none" stroke="var(--fg3)" stroke-width="1.5" />
    <text x="59" y="20" font-size="7" font-weight="600" fill="var(--fg1)">GIT binary</text>
    {#each [28, 36, 44] as y, i}<text x="59" y={y + 4} font-size="7" font-family="monospace" fill="var(--fg3)">{['TcmZQz', 'QcmZQz', 'Hc${Nk'][i]}</text>{/each}
  {:else if name === 'patch-eol'}
    <!-- CRLF と LF だけの違いも差分に -->
    <rect x="1" y="1" width="110" height="62" rx="6" fill="var(--bg1)" stroke="var(--stroke1)" />
    {#each [{ y: 22, s: '-', eol: 'CRLF', c: '#d13438' }, { y: 42, s: '+', eol: 'LF', c: '#107c10' }] as l}
      <text x="9" y={l.y + 4} font-size="11" font-weight="700" fill={l.c}>{l.s}</text>
      <rect x="20" y={l.y - 2} width="44" height="5" rx="1" fill="var(--stroke1)" />
      <rect x="70" y={l.y - 7} width={l.eol === 'CRLF' ? 32 : 20} height="13" rx="3" fill={l.c} opacity=".15" />
      <text x="73" y={l.y + 3} font-size="8" font-weight="600" fill={l.c}>{l.eol}</text>
    {/each}
  {/if}
</svg>

<style>
  .art {
    display: block;
    flex: none;
    font-family: var(--ui-font);
  }
</style>
