// jsdom の最小限の型宣言（テストで新しいウィンドウを作るためだけに使用）
declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string, options?: { url?: string });
    readonly window: Window & typeof globalThis;
  }
}
