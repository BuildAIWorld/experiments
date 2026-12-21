# 大陆推演沙盘

[世界模拟](../README.md) · [EXP-0001 复现与边界](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/world-evolution.md)

在仓库根运行 `npm run world`，打开 [本地沙盘](http://127.0.0.1:5174/)。点击“创世”从 108 格开始。切换阶段、播放、拖动或缩放地图，点选已探索地块查看局部立体地形。

[world.js](world.js)管理模拟状态和扩张，[atlas.js](atlas.js)管理投影、画布和交互，[relief.js](relief.js)负责局部预览缓存。[world.test.js](world.test.js)验证扩张边界和上限。独立服务及打包配置见 [Vite 配置](../../vite.config.js)。

## 固定绘图输入

sandbox.js、sandboxRelief.js 和 logo.svg 从 My AI World 原仓的官方系统素材逐字节提取。[来源清单](../../art.json)记录原仓提交、源路径和 SHA-256。开发服务仅开放当前沙盘目录。更新时复核来源与授权、替换相应文件并更新清单，再运行 npm test 与 npm run build。正式素材仍归 assets 维护。
