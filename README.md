# My AI World 实验

[运行边界](https://github.com/BuildAIWorld/docs/blob/main/development/experiments/README.md)

在仓库根目录用 Node.js 24 执行 `npm ci` 安装实验依赖。实验不需要启动 DApp、链节点或世界节点。隔离测试禁止读取 web 入口及 world-node 服务源码。

| 根目录命令 | 用途 |
| --- | --- |
| `npm run world` | 启动[大陆推演](simulation/world-evolution/README.md)，访问 [127.0.0.1:5174](http://127.0.0.1:5174/) |
| `npm run neighborhood` | 运行[邻里副本](infrastructure/neighborhood/README.md) |
| `npm run blueprint` | 运行[蓝图还原](infrastructure/blueprint/README.md) |
| `npm run test` | 运行全部实验的离线检查 |
| `npm run build` | 独立打包沙盘，输出到 simulation/world-evolution/dist |

[世界模拟](simulation/README.md)和[基础设施](infrastructure/README.md)按研究问题组织。使用模拟数据。正式模块禁止导入实验代码。新增研究项目先确认文档和目录，见[开发约定](AGENTS.md)。

[固定素材](art.json)由[隔离与完整性测试](isolation.test.js)校验。[持续集成](.github/workflows/README.md)在独立检出中运行。依赖由 package-lock.json 固定，其他仓库无需检出。适用许可见 [LICENSE](LICENSE)。
