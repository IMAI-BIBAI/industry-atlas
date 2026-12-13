import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { adminApi } from './admin-server';

// GitHub Pages のリポジトリ配下（/リポジトリ名/）でも動くよう相対パスで出力する。
// 画面遷移は HashRouter なので、直接URLアクセスでも 404 にならない。
// adminApi は開発サーバー（npm run admin / npm run dev）のときだけ動く管理者用ツールの読み書き。公開物には含まれない。
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), adminApi()],
});
