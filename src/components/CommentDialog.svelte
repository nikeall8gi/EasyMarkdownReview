<script lang="ts" module>
  export interface CommentInput {
    /** 分類名（既存の分類名なら その分類、それ以外は新しい分類として記録） */
    category: string;
    author: string;
    body: string;
    /** 編集時のみ：対応状況と対応内容 */
    status?: 'open' | 'done';
    response?: string;
  }
</script>

<script lang="ts">
  /**
   * コメントの追加・編集。分類と記入者は「プルダウンから選ぶ」か「直接入力」できる
   * （レビュー会議で書記が他の人の発言を記録するときなど）。
   */
  import type { Category } from '../lib/settings';
  import type { CommentAnchor, ReviewComment } from '../lib/types';
  import Icon from './Icon.svelte';

  interface Props {
    anchor: CommentAnchor;
    editing: ReviewComment | null;
    categories: Category[];
    /** 既定の記入者（直前に使った記入者、なければユーザー名） */
    author: string;
    /** 記入者の候補（ユーザー名・最近使った名前・この文書のコメントの記入者） */
    authors?: string[];
    /** 分類の候補に追加する名前（設定にない、既存コメントで使われた分類） */
    extraCategories?: string[];
    fileLabel: string;
    onSave: (input: CommentInput) => void;
    onClose: () => void;
  }
  let { anchor, editing, categories, author, authors = [], extraCategories = [], fileLabel, onSave, onClose }: Props = $props();
  let category = $state('');
  let who = $state('');
  let body = $state('');
  let status = $state<'open' | 'done'>('open');
  let response = $state('');
  let area: HTMLTextAreaElement;

  $effect.pre(() => {
    category = editing?.categoryName ?? categories[0]?.name ?? '';
    who = editing?.author ?? author;
    body = editing?.body ?? '';
    status = editing?.status ?? 'open';
    response = editing?.response ?? '';
  });

  $effect(() => {
    area?.focus();
  });

  const catNames = $derived([...new Set([...categories.map((c) => c.name), ...extraCategories])]);
  const authorList = $derived([...new Set([author, ...authors].map((a) => a.trim()).filter(Boolean))]);
  const colorOf = (name: string) => categories.find((c) => c.name === name.trim())?.color ?? '#707070';
  const valid = $derived(!!body.trim() && !!category.trim() && !!who.trim());

  function save() {
    if (!valid) {
      (!body.trim() ? area : document.querySelector<HTMLInputElement>(!category.trim() ? '#cd-cat' : '#cd-author'))?.focus();
      return;
    }
    onSave({ category: category.trim(), author: who.trim(), body: body.trim(), ...(editing ? { status, response: response.trim() } : {}) });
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
        category = c.name;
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
    <div class="cats" role="radiogroup" aria-label="分類（クイック選択）">
      {#each categories as c, i}
        <button class="cat" class:on={category.trim() === c.name} style="--c:{c.color}" role="radio" aria-checked={category.trim() === c.name} title="Alt+{i + 1}" onclick={() => (category = c.name)}>
          <span class="dot"></span>{c.name}
        </button>
      {/each}
    </div>
    <div class="meta">
      <label class="fld">
        <span>分類</span>
        <span class="combo"><span class="dot" style="--c:{colorOf(category)}"></span><input id="cd-cat" class="input" list="cd-cat-list" bind:value={category} placeholder="選択または入力" autocomplete="off" /></span>
      </label>
      <label class="fld">
        <span>記入者（発言者）</span>
        <span class="combo"><Icon name="user" size={14} /><input id="cd-author" class="input" list="cd-author-list" bind:value={who} placeholder="選択または入力" autocomplete="off" /></span>
      </label>
      <datalist id="cd-cat-list">{#each catNames as n}<option value={n}></option>{/each}</datalist>
      <datalist id="cd-author-list">{#each authorList as n}<option value={n}></option>{/each}</datalist>
    </div>
    <textarea class="textarea" rows="6" placeholder="コメントを入力（Markdown 可）" bind:value={body} bind:this={area}></textarea>
    {#if editing}
      <div class="resp">
        <div class="rhead">
          <span>対応</span>
          <div class="seg" role="radiogroup" aria-label="対応状況">
            <button class:on={status === 'open'} role="radio" aria-checked={status === 'open'} onclick={() => (status = 'open')}>未対応</button>
            <button class:on={status === 'done'} role="radio" aria-checked={status === 'done'} onclick={() => (status = 'done')}><Icon name="check" size={14} />対応済み</button>
          </div>
        </div>
        <textarea class="textarea small" rows="3" placeholder="対応内容（どう直したか・回答など。任意）" bind:value={response} aria-label="対応内容"></textarea>
      </div>
    {/if}
    <footer>
      <span class="muted hint">分類・記入者は一覧から選ぶか、直接入力できます</span>
      <span class="spacer"></span>
      <span class="muted hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> で保存</span>
      <button class="btn" onclick={onClose}>キャンセル</button>
      <button class="btn primary" onclick={save} disabled={!valid}>保存</button>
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
  .meta {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .fld {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--fg2);
  }
  .combo {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .combo .input {
    flex: 1;
    min-width: 0;
  }
  .combo .dot {
    background: var(--c);
  }
  .textarea {
    min-height: 120px;
    font-size: 14px;
  }
  .resp {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border-radius: var(--radius-l);
    background: var(--bg3);
  }
  .rhead {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--fg2);
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--stroke1);
    border-radius: var(--radius-m, 4px);
    overflow: hidden;
  }
  .seg button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 12px;
    border: 0;
    background: var(--bg1);
  }
  .seg button.on {
    background: var(--bg-selected);
    color: var(--brand-fg);
    font-weight: 600;
  }
  .textarea.small {
    min-height: 64px;
    font-size: 13px;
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
