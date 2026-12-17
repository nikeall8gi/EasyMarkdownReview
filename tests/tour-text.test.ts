import { describe, expect, it } from 'vitest';
import tourSrc from '../src/components/Tour.svelte?raw';
import enJson from '../src/locales/en.json';

// ツアーの説明は短く：日本語 60 文字まで・文末は「。」、英語は 110 文字まで
const tour = tourSrc as string;
const en = (enJson as { messages: Record<string, string> }).messages;
const texts = [...tour.matchAll(/text: tl\('([^']*)'\)/g)].map((m) => m[1]);

describe('はじめてのツアーの文', () => {
  it('ステップが読み取れる', () => {
    expect(texts.length).toBeGreaterThan(20);
  });

  it.each(texts)('%s', (ja) => {
    expect([...ja].length).toBeLessThanOrEqual(60);
    expect(ja.endsWith('。')).toBe(true);
    expect(en[ja]).toBeTruthy();
    expect(en[ja].length).toBeLessThanOrEqual(110);
  });
});
