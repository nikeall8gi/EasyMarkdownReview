/**
 * 最初に読み込まれるモジュール。ほかのどのコードよりも先にネットワークガードを有効にする。
 * （ES モジュールは import の順に評価されるため、main.ts の先頭で import する）
 */
import { installNetGuard } from './netguard';

installNetGuard(window);
