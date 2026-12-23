# Mercedes-AMG GT3 · WebGPU 实时光影展厅

[打开在线展厅](https://adamjy11.github.io/mercedes-amg-gt3-webgpu/) · [下载离线单文件](https://github.com/adamjy11/mercedes-amg-gt3-webgpu/releases/latest/download/mercedes-amg-gt3-webgpu.html)

请使用支持 WebGPU 并开启硬件加速的桌面版 Chrome。下载后直接打开 HTML，车模、贴图和渲染代码都已内嵌。

在蜂窝影棚、落日海岸和暗夜隧道之间切换，拖动观察车身反射，滚轮缩放。可选原赛道涂装和六种车漆。数字键 1–5 切换固定机位，6 开启电影巡礼。L 切换车灯，H 隐藏或显示面板。

## 本地构建

使用 Node.js 22.22.3，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
```

构建会读取 `src/` 与 `assets/mercedes_amg_gt3.glb`，生成内容相同的 `index.html` 和 `mercedes-amg-gt3-webgpu.html`。修改源码后请一并提交重新构建的首页。推送至 main 后，GitHub Pages 自动部署根目录的静态首页。

macOS 上安装 Chrome 与 Python Playwright 后，可执行 `python3 scripts/qa_chrome_webgpu.py` 做断网测试。截图、帧率和交互记录保存在 `screenshots/amg/`。

## 模型与依赖

车模来自 vecarz 在 Sketchfab 发布的 [Mercedes-AMG GT3 | www.vecarz.com](https://sketchfab.com/3d-models/mercedes-amg-gt3-wwwvecarzcom-6a3f7e3455064721b74b7f0b66427a07)。展厅调整了尺寸、轮胎位置、材质和灯具，使用 Meshopt 和 WebP 压缩。改编车模沿用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)，仅供非商业使用，分享时须署名并采用相同许可。本项目为独立展示作品。

仓库已含构建所需的车模。如需重新处理原模型，可将原始 GLB 放在 `assets/source_mercedes_amg_gt3.glb`，安装 cwebp 后运行 `node scripts/prepare-amg.mjs`，再重新构建。

[Three.js 和 meshoptimizer 许可声明](THIRD_PARTY_NOTICES.txt)
