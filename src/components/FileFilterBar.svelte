<script lang="ts">
  /**
   * フォルダツリーの絞り込み欄（PC のフォルダ・GitLab で共通）。
   * 拡張子（Markdown のみ／すべて／指定）と、名前（部分一致・* ? 可）で絞り込む。
   */
  import { describeExtFilter, parseExts, type ExtFilter, type ExtMode } from '../lib/fileFilter';
  import Icon from './Icon.svelte';
  import { tl } from '../lib/i18n.svelte';

  let {
    ext,
    name = $bindable(''),
    onExt,
    idPrefix,
  }: {
    ext: ExtFilter;
    name?: string;
    onExt: (f: ExtFilter) => void;
    idPrefix: string;
  } = $props();

  const setMode = (mode: ExtMode) => onExt({ ...ext, mode });
  const invalid = $derived(ext.mode === 'custom' && ext.exts.trim() !== '' && parseExts(ext.exts).length === 0);
</script>

<div class="ffbar">
  <div class="line">
    <label class="vh" for="{idPrefix}-ext">{tl('拡張子')}</label>
    <select id="{idPrefix}-ext" class="input sel" title={tl('表示するファイルの拡張子：{describeExtFilter}', { describeExtFilter: describeExtFilter(ext) })} value={ext.mode} onchange={(e) => setMode((e.currentTarget as HTMLSelectElement).value as ExtMode)}>
      <option value="md">{tl('Markdown のみ')}</option>
      <option value="all">{tl('すべてのファイル')}</option>
      <option value="custom">{tl('拡張子を指定…')}</option>
    </select>
    {#if ext.mode === 'custom'}
      <input
        class="input grow"
        class:bad={invalid}
        spellcheck="false"
        placeholder={tl('例: md, txt, csv')}
        title={tl('表示する拡張子を「md, txt, csv」のように指定します。空欄ならすべて表示します')}
        aria-label={tl('表示する拡張子')}
        value={ext.exts}
        onchange={(e) => onExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
        onkeydown={(e) => e.key === 'Enter' && onExt({ ...ext, exts: (e.currentTarget as HTMLInputElement).value })}
      />
    {/if}
  </div>
  <div class="line search">
    <Icon name="search" size={14} />
    <input
      class="input grow"
      type="search"
      spellcheck="false"
      placeholder={tl('名前で絞り込み（* ? も可）')}
      title={tl('ファイル名の一部で絞り込みます。大文字と小文字は区別しません。* は任意の文字列、? は任意の 1 文字です。空白で区切ると、すべてを含むものに絞ります。開いたことのあるフォルダの中が対象です')}
      aria-label={tl('名前で絞り込み')}
      bind:value={name}
      onkeydown={(e) => {
        if (e.key === 'Escape' && name) {
          name = '';
          e.stopPropagation();
        }
      }}
    />
  </div>
</div>

<style>
  .ffbar {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--stroke2);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .search {
    color: var(--fg3);
  }
  .sel {
    flex: none;
    max-width: 150px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .input {
    height: 26px;
    font-size: 12px;
  }
  .bad {
    border-color: var(--danger);
  }
  .vh {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
