import './clock' // ほかのモジュールより先に時刻をそろえる（テストのときだけ）
import './theme-init' // 最初の描画からテーマの色にする
import '@fontsource-variable/noto-sans-jp/wght.css'
import '@fontsource/noto-sans-mono/latin-400.css'
import '@fontsource/noto-sans-mono/latin-500.css'
import './app.css'
import jpFaces from '@fontsource-variable/noto-sans-jp/wght.css?inline'
import { mount } from 'svelte'
import App from './components/App.svelte'
import { trackInputMode } from './lib/inputMode'
import { monoFallbackCss } from './lib/monoFallback'

// 等幅の中の日本語の字体（上下の高さを Noto Sans Mono にそろえた Noto Sans JP の別名。lib/monoFallback.ts）
const monoJp = document.createElement('style')
monoJp.textContent = monoFallbackCss(jpFaces)
document.head.append(monoJp)

trackInputMode()
mount(App, { target: document.getElementById('app')! })
