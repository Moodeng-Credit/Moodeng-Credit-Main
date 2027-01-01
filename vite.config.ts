import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';
import mkcert from 'vite-plugin-mkcert';

import { libraryFilesPlugin } from './scripts/libraryFiles';
import { routePreloadsPlugin } from './scripts/routePreloads';
import { stableChunks, wordsApartPlugin } from './scripts/stableChunks';
import { steadyNamesPlugin } from './scripts/steadyNames';

const require = createRequire(import.meta.url);

const getPackageRoot = (packageName: string, resolvePaths?: string[]) => {
   const resolvedEntry = resolvePaths ? require.resolve(packageName, { paths: resolvePaths }) : require.resolve(packageName);
   let currentPath = path.dirname(resolvedEntry);

   while (currentPath !== path.dirname(currentPath)) {
      const packageJsonPath = path.join(currentPath, 'package.json');

      if (existsSync(packageJsonPath)) {
         const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { name?: string };

         if (packageJson.name === packageName) {
            return currentPath;
         }
      }

      currentPath = path.dirname(currentPath);
   }

   throw new Error(`Could not resolve package root for ${packageName}`);
};

const idkitPackageRoot = getPackageRoot('@worldcoin/idkit');
const idkitCorePackageRoot = getPackageRoot('@worldcoin/idkit-core', [idkitPackageRoot]);
const idkitWasmFileName = 'idkit_wasm_bg.wasm';
const idkitWasmPath = path.resolve(idkitCorePackageRoot, 'dist', idkitWasmFileName);

const configureWasmMiddleware = (server: ViteDevServer | PreviewServer) => {
   server.middlewares.use((req, res, next) => {
      const requestPath = req.url?.split('?')[0];

      if (!requestPath?.endsWith('.wasm')) {
         next();
         return;
      }

      res.setHeader('Content-Type', 'application/wasm');

      if (requestPath.endsWith(`/${idkitWasmFileName}`)) {
         const stream = createReadStream(idkitWasmPath);
         stream.on('error', next);
         stream.pipe(res);
         return;
      }

      next();
   });
};

const wasmMimePlugin = (): Plugin => ({
   name: 'wasm-mime',
   configureServer(server) {
      configureWasmMiddleware(server);
   },
   configurePreviewServer(server) {
      configureWasmMiddleware(server);
   }
});

// `vite build` leaves a lingering open handle that keeps the Node process alive
// after the bundle is written, so the build command never exits. Locally this is
// invisible; on CI (Vercel) the build hangs until the 45-minute timeout and is
// marked as failed. `closeBundle` runs only after all output is flushed to disk,
// so forcing an exit here is safe and only affects build (not dev/preview/test).
const forceExitAfterBuildPlugin = (): Plugin => ({
   name: 'force-exit-after-build',
   closeBundle() {
      if (process.env.npm_lifecycle_event?.startsWith('build')) {
         process.exit(0);
      }
   }
});

// The guarded /admin route pages (App.tsx loads exactly these with lazy()). The build names their chunks
// admin-*, which is how scripts/check-bundle-no-tiers.mjs tells the team files from what a borrower's browser
// loads: the tier names, the tier table and its peso edges may only be in files these lead to.
export const ADMIN_ROUTE_ROOTS = [
   'src/app/admin/page.tsx',
   'src/app/admin/user/UserDossierPage.tsx',
   'src/app/admin/incomeCheck/IncomeCheckDetailPage.tsx',
   'src/app/admin/LessonsPreviewPage.tsx'
];
const isAdminRouteRoot = (moduleId: string | null | undefined) => {
   const id = (moduleId ?? '').split('?')[0].split(path.sep).join('/');
   return ADMIN_ROUTE_ROOTS.some((root) => id.endsWith(`/${root}`));
};

// https://vite.dev/config/
// Force re-bundle
export default defineConfig(() => {
   // Check if we are running the local dev script
   const isLocal = process.env.npm_lifecycle_event === 'dev:local';

   return {
      plugins: [
         wasmMimePlugin(),
         react(),
         isLocal ? mkcert() : null,
         routePreloadsPlugin(() => readFileSync(path.resolve(__dirname, 'src/App.tsx'), 'utf8')),
         libraryFilesPlugin(__dirname),
         steadyNamesPlugin(),
         wordsApartPlugin(__dirname),
         forceExitAfterBuildPlugin()
      ].filter(Boolean),
      resolve: {
         alias: {
            '@': path.resolve(__dirname, './src')
         }
      },
      build: {
         rollupOptions: {
            output: {
               // What does not change keeps its file name from release to release (scripts/stableChunks.ts).
               manualChunks: stableChunks(),
               // Only what it names: else each of those files also takes along whatever its code mentions, used or not.
               onlyExplicitManualChunks: true,
               // Vite's default name, with "admin-" in front for the team route pages (see ADMIN_ROUTE_ROOTS).
               // A lazily loaded chunk that holds one of those pages (by its modules: a page other team files
               // import from has no "facade" id of its own).
               chunkFileNames: (chunk: { isDynamicEntry?: boolean; facadeModuleId?: string | null; moduleIds?: string[] }) =>
                  chunk.isDynamicEntry && (isAdminRouteRoot(chunk.facadeModuleId) || (chunk.moduleIds ?? []).some(isAdminRouteRoot))
                     ? 'assets/admin-[name]-[hash].js'
                     : 'assets/[name]-[hash].js'
            }
         }
      },
      server: {
         port: 3000,
         host: isLocal ? true : false,
         allowedHosts: ['.ngrok-free.app', '.ngrok.io']
      },
      test: {
         environment: 'jsdom',
         setupFiles: './src/test/setup.ts',
         include: ['src/**/*.{test,spec}.ts'],
         exclude: ['e2e/**', 'node_modules/**'],
         coverage: {
            provider: 'v8',
            reporter: ['text', 'html', 'json', 'lcov'],
            reportsDirectory: './coverage'
         }
      }
   };
});
