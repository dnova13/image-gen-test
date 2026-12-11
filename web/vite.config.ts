// 서버판에서 화면만 따로 빌드할 때 쓰는 설정 (앱판은 app/electron.vite.config.ts를 쓴다)
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()]
})
