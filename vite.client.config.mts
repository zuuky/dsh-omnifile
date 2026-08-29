import { defineConfig } from 'vite'
import { CLIENT_EXTERNAL, moduleLoaderWrap, root, shared } from './build/shared.mjs'

export default defineConfig({
    ...shared,
    plugins: [moduleLoaderWrap('dsh-omnifile')],
    build: {
        emptyOutDir: false,
        minify: false,
        target: 'es2022',
        outDir: 'lib',
        lib: {
            entry: root + '/src/client/index.ts',
            formats: ['cjs'],
            fileName: () => 'client.js',
        },
        rollupOptions: {
            /* react 由 DSH ModuleLoader 的 require 解析；common.ts 构建期内联
             * （@deepseek-ai/dsh-client-runtime 自 0.1.2-alpha.1 拆包移除，不再外部化） */
            external: (id: string) => CLIENT_EXTERNAL.includes(id),
        },
    },
})
