<script lang="ts">
  import { ICONS, type IconName } from '../lib/icons';
  let { name, size = 20, class: cls = '' }: { name: IconName; size?: number; class?: string } = $props();
</script>

<svg
  class="ico {cls}"
  width={size}
  height={size}
  viewBox="0 0 20 20"
  aria-hidden="true"
  fill="none"
  stroke="currentColor"
  stroke-width={name === 'more' ? 2.4 : 1.45}
  stroke-linecap="round"
  stroke-linejoin="round"><path d={ICONS[name]} /></svg>

<style>
  .ico {
    flex: none;
    display: block;
  }
</style>
