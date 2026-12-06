<script lang="ts">
  /** ブランチの流れの図の 1 行分（点と線）。行の高さに合わせた小さな SVG */
  import { graphColor, type GraphRow } from '../lib/gitGraph';

  let { row, width, h = 28, mark = false }: { row: GraphRow; width: number; h?: number; mark?: boolean } = $props();
  const STEP = 14;
  /** 行の境目（罫線）で線が途切れないよう、上下に少しはみ出して描く */
  const EXT = 3;
  const x = (i: number) => 8 + i * STEP;
  const mid = $derived(h / 2);
  const path = (from: number, to: number, y1: number, y2: number) =>
    from === to ? `M${x(from)} ${y1}V${y2}` : `M${x(from)} ${y1}C${x(from)} ${(y1 + y2) / 2} ${x(to)} ${(y1 + y2) / 2} ${x(to)} ${y2}`;
</script>

<svg class="graph" width={x(width - 1) + 8} height={h} aria-hidden="true">
  {#each row.segs as s}
    <path
      d={s.kind === 'pass' ? path(s.from, s.to, -EXT, h + EXT) : s.kind === 'top' ? path(s.from, s.to, -EXT, mid) : path(s.from, s.to, mid, h + EXT)}
      stroke={graphColor(s.color)}
      stroke-width="2.5"
      fill="none"
    />
  {/each}
  <circle cx={x(row.lane)} cy={mid} r={mark ? 5.5 : 4.5} fill={mark ? graphColor(row.color) : 'var(--bg1)'} stroke={graphColor(row.color)} stroke-width="2.5" />
</svg>

<style>
  .graph {
    display: block;
    flex: none;
    overflow: visible;
  }
</style>
