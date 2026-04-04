import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: 'https://intervals.icu',
        changeOrigin: true,
        secure: true,
        cookieDomainRewrite: 'localhost',
        headers: {
          'Origin': 'https://intervals.icu'
        }
      },
      '/db': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      // LLM API 代理 - 解决 CORS 问题（阿里云 DashScope 等）
      '/llm': {
        target: 'https://dashscope.aliyuncs.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/llm/, ''),
      },
      // 通义灵码 API 代理
      '/llm-coding': {
        target: 'https://coding.dashscope.aliyuncs.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/llm-coding/, ''),
      }
    }
  }
})
