/**
 * Builds a 100% self-contained offline single-file HTML bundle
 * embedding Three.js 0.187.0 WebGPU + TSL + app code + base64 Mercedes-AMG GT3 GLB!
 */
import { gzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

import {fileURLToPath} from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const GLB_PATH = path.join(ROOT, 'assets', 'mercedes_amg_gt3.glb');
const TPL_PATH = path.join(ROOT, 'src', 'template.html');
const OUT_INDEX = path.join(ROOT, 'index.html');
const OUT_NAMED = path.join(ROOT, 'mercedes-amg-gt3-webgpu.html');

// Custom resolver for three/webgpu, three/tsl, three/addons/*
const threeWebGPUPlugin = {
  name: 'three-webgpu-resolver',
  setup(build) {
    const threeDir = path.resolve(path.dirname(fileURLToPath(import.meta.resolve('three'))), '..');
    build.onResolve({ filter: /^three\/webgpu$/ }, () => ({
      path: path.join(threeDir, 'build', 'three.webgpu.js'),
    }));
    build.onResolve({ filter: /^three\/tsl$/ }, () => ({
      path: path.join(threeDir, 'build', 'three.tsl.js'),
    }));
    build.onResolve({ filter: /^three\/addons\// }, (args) => ({
      path: path.join(threeDir, 'examples', 'jsm', args.path.slice('three/addons/'.length)),
    }));
    build.onResolve({ filter: /^three$/ }, () => ({
      path: path.join(threeDir, 'build', 'three.webgpu.js'),
    }));
  },
};

async function run() {
  const result = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'main.js')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    minify: true,
    write: false,
    plugins: [threeWebGPUPlugin],
  });

  const jsCode = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  const glbBuf = fs.readFileSync(GLB_PATH);
  const glbB64 = gzipSync(glbBuf, {level:9}).toString('base64');

  const tpl = fs.readFileSync(TPL_PATH, 'utf8');
  const html = tpl
    .replace('<!--__INLINE_GLB__-->', `<script>window.__AMG_GT3_GZIP_B64__="${glbB64}";</script>`)
    .replace('<!--__INLINE_BUNDLE__-->', () => `<script type="module">\n${jsCode}\n</script>`);

  fs.writeFileSync(OUT_INDEX, html, 'utf8');
  fs.writeFileSync(OUT_NAMED, html, 'utf8');

  console.log(`Built offline single-file HTML:`);
  console.log(`  - ${OUT_INDEX} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  - ${OUT_NAMED} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  - Embedded GLB: ${(glbBuf.length / 1024).toFixed(1)} KB | Bundled JS: ${(Buffer.byteLength(jsCode) / 1024).toFixed(1)} KB`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
