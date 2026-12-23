import { createSSRApp } from 'vue'
import App from './App.vue'
// #ifdef H5
import { enableKeyboard } from './services/keyboard'
enableKeyboard()
// #endif
export function createApp() {
  return { app: createSSRApp(App) }
}
