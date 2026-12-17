import { defineConfig } from 'tsup'

/**
 * Bundle the workspace packages (they ship TypeScript source) and keep every npm dependency
 * external. Bundling CommonJS dependencies into ESM breaks their `require` calls, so any package
 * the worker needs at runtime must be listed in this package's dependencies.
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    // Applies database migrations; used by the Docker migrate service.
    migrate: '../../packages/db/src/migrate.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@sendry\//],
  esbuildPlugins: [
    {
      name: 'externalize-npm',
      setup(build) {
        build.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith('@sendry/') ? undefined : { path: args.path, external: true },
        )
      },
    },
  ],
})
