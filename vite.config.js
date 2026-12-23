import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
const plugin = typeof uni === 'function' ? uni : uni.default
export default defineConfig({
  plugins:[plugin()],
  server:{proxy:{'/api':{target:'http://127.0.0.1:4318', changeOrigin:true}}}
})