<script lang="ts">
  import type { Category } from '../lib/settings';
  import type { CommentAnchor, ReviewComment } from '../lib/types';
  import Icon from './Icon.svelte';

  interface Props {
    anchor: CommentAnchor;
    editing: ReviewComment | null;
    categories: Category[];
    author: string;
    fileLabel: string;
    onSave: (categoryId: string, body: string) => void;
    onClose: () => void;
  }
  let { anchor, editing, categories, author, fileLabel, onSave, onClose }: Props = $props();
  let categoryId = $state('');
  let body = $state('');
  let area: HTMLTextAreaElement;

  $effect.pre(() => {
    categoryId = editing?.categoryId ?? categories[0]?.id ?? '';
    body = editing?.body ?? '';
  });

  $effect(() => {
    area?.focus();
  });

  function save() {
    if (!body.trim()) {
      area.focus();
      return;
    }
    onSave(categoryId, body.trim());
    onClose();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && e.ctrlKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.altKey && /^[1-9]$/.test(e.key)) {
      const c = categories[Number(e.key) - 1];
      if (c) {
        e.preventDefault();
        categoryId = c.id;
      }
    }
  }
  const sideLabel = $derived(anchor.side === 'left' ? '左（旧）' : anchor.side === 'right' ? '右（新）' : '本文');
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scrim" onmousedown={(e) => e.target === e.currentTarget && onClose()}>
  <div class="dlg card" role="dialog" aria-modal="true" aria-label="コメント" tabindex="-1" onkeydown={onKey}>
    <header>
      <Icon name={editing ? 'edit' : 'commentAdd'} />
      <h2>{editing ? 'コメントを編集' : 'コメントを追加'}</h2>
      <button class="btn subtle icon" title="閉じる (Esc)" onclick={onClose}><Icon name="close" /></button>
    </header>
    <div class="loc">
      <span class="badge">{sideLabel}</span>
      <span class="badge">L{anchor.lineStart}{anchor.lineEnd !== anchor.lineStart ? `-${anchor.lineEnd}` : ''}</span>
      <span class="badge">{anchor.origin === 'preview' ? 'プレビューから' : 'テキストから'}</span>
      <span class="file" title={fileLabel}>{fileLabel}</span>
    </div>
    {#if anchor.quote}
      <blockquote class="quote">{anchor.quote}</blockquote>
    {/if}
    <div class="cats" role="radiogroup" aria-label="分類">
      {#each categories as c, i}
        <button class="cat" class:on={categoryId === c.id} style="--c:{c.color}" role="radio" aria-checked={categoryId === c.id} title="Alt+{i + 1}" onclick={() => (categoryId = c.id)}>
          <span class="dot"></span>{c.name}
        </button>
      {/each}
    </div>
    <textarea class="textarea" rows="6" placeholder="コメントを入力（Markdown 可）" bind:value={body} bind:this={area}></textarea>
    <footer>
      <span class="muted"><Icon name="user" size={14} /> {author}</span>
      <span class="spacer"></span>
      <span class="muted hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> で保存</span>
      <button class="btn" onclick={onClose}>キャンセル</button>
      <button class="btn primary" onclick={save} disabled={!body.trim()}>保存</button>
    </footer>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 800;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.32);
  }
  .dlg {
    width: min(620px, calc(100vw - 40px));
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: var(--shadow64);
    border-radius: var(--radius-xl);
    outline: none;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }
  .loc {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .file {
    font-size: 12px;
    color: var(--fg3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .quote {
    margin: 0;
    max-height: 96px;
    overflow: auto;
    padding: 6px 10px;
    border-left: 3px solid var(--stroke1);
    background: var(--bg3);
    color: var(--fg2);
    font-size: 13px;
    white-space: pre-wrap;
    user-select: text;
  }
  .cats {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .cat {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: 15px;
    border: 1px solid var(--stroke1);
    background: var(--bg1);
  }
  .cat:hover {
    background: var(--bg-hover);
  }
  .cat.on {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 14%, var(--bg1));
    font-weight: 600;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--c);
  }
  .textarea {
    min-height: 120px;
    font-size: 14px;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  footer .muted {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
  }
  .spacer {
    flex: 1;
  }
</style>
