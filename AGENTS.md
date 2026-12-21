# Experiments 开发约定

## 本地共享文档

从本仓根向上一级进入 `../docs/`，先读 `../docs/README.md`。本机标准布局为 `build-ai-world/experiments` 与 `build-ai-world/docs` 同级。路径均相对于仓库根，不相对于当前子目录。

遇到 https://github.com/BuildAIWorld/docs 链接，只读对应的本机文档。去掉 /blob/main/、/tree/main/ 或 /raw/main/，将余下路径接到 ../docs/，目录取 README.md，锚点定位标题。不得越出文档根。例如 /blob/main/development/experiments/README.md 对应 ../docs/development/experiments/README.md。固定版本用 git -C ../docs show <版本>:<相对路径>。缺失时说明缺失项并询问，不自动访问 GitHub、拉取、切换分支或复制文档进本仓。

## 开发流程

1. 在联合工作区遵守上级 AGENTS.md。先读本仓 README、目标路径各级说明、工作树和暂存区差异。检查本仓与共享文档的 Git 状态，保护其他会话改动。
2. 先读 ../docs/development/experiments/README.md、../docs/experiments/README.md、../docs/planning/boards/experiments/README.md。列出范围、依据和验证方法。立项、行为变更先写文档并取得用户确认，新建项目目录须另行确认路径，除非用户明确豁免。
3. 隔离真实钱包、用户数据与生产链。实验只使用可复现样本和授权的固定输入，不依赖兄弟仓源码。正式产品不得导入实验实现。
4. 更新各级技术 README 和共享文档中的验证、变更、迭代与看板。运行 npm test、npm run build 与 git diff --check。只按用户要求选择性提交和推送。
