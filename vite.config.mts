import type { SpawnOptions } from 'node:child_process'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { notBundle } from 'vite-plugin-electron/plugin'
import electron from 'vite-plugin-electron/simple'

const repositoryRoot = resolve('.')

const startElectron = async ({
  startup,
}: {
  startup: (argv?: string[], options?: SpawnOptions) => Promise<boolean>
}): Promise<void> => {
  await startup(process.platform === 'linux' ? ['.', '--ozone-platform=x11'] : ['.'], {
    cwd: repositoryRoot,
  })
}

export default defineConfig({
  root: resolve(repositoryRoot, 'src/renderer'),
  base: './',
  publicDir: resolve(repositoryRoot, 'src/renderer/public'),
  plugins: [
    react({}),
    electron({
      main: {
        entry: resolve(repositoryRoot, 'src/main/index.ts'),
        onstart: startElectron,
        vite: {
          root: repositoryRoot,
          plugins: [notBundle({})],
          resolve: {
            alias: {
              '@main': resolve(repositoryRoot, 'src/main'),
              '@shared': resolve(repositoryRoot, 'src/shared'),
            },
          },
          build: {
            outDir: resolve(repositoryRoot, 'out/main'),
            emptyOutDir: true,
            rollupOptions: {
              external: ['koffi'],
            },
          },
        },
      },
      preload: {
        input: resolve(repositoryRoot, 'src/preload/index.ts'),
        onstart: startElectron,
        vite: {
          root: repositoryRoot,
          plugins: [notBundle({})],
          resolve: {
            alias: {
              '@shared': resolve(repositoryRoot, 'src/shared'),
            },
          },
          build: {
            outDir: resolve(repositoryRoot, 'out/preload'),
            emptyOutDir: true,
          },
        },
      },
    }),
  ],
  resolve: {
    alias: {
      '@renderer': resolve(repositoryRoot, 'src/renderer/src'),
      '@shared': resolve(repositoryRoot, 'src/shared'),
    },
  },
  build: {
    outDir: resolve(repositoryRoot, 'out/renderer'),
    emptyOutDir: true,
  },
})
