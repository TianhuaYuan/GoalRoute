# 2026-11-20 runtime 镜像 git SHA 打标

> 分支：`dev/backend-plan-20261120`，HEAD=`4eee31f`
> 范围：`scripts/build-runtime.ps1`、运行手册与发布回滚文档。
> 边界：只构建与本地打标，不部署、不 push registry、不改运行栈。

## 1. 需求

生产就绪设计把「镜像打 git SHA 标签」列为发布与回滚的前置项。此前只能手工 `docker build --target runtime -t ...`，标签与提交没有机器可验证的绑定。本轮加一个一条命令脚本，把当前 HEAD 同时打成完整 SHA 与 7 位短 SHA 两个标签，并在构建后做导入冒烟。

## 2. 脚本行为

`scripts/build-runtime.ps1`：

1. 从脚本位置推断仓库根目录与 `backend` 构建上下文。
2. `git -C <repo> rev-parse HEAD`，校验为 40 位十六进制。
3. `docker build --target runtime -t <repo>:<full-sha> -t <repo>:<short-sha> <context>`。
4. `docker run --rm <repo>:<full-sha> python -c "import app.main; print('runtime import ok')"`。
5. 任一步失败即 exit 1；不执行 `docker compose`，不启动服务，不推送镜像。

`-SkipSmoke` 可跳过导入冒烟，用于只需要快速打标的场景。

## 3. 实测

命令：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-runtime.ps1
```

首次运行暴露一个 Windows PowerShell 引号问题：把 `python -c 'import app.main; print("runtime import ok")'` 传给原生 docker 时内层双引号被吞，得到：

```txt
File "<string>", line 1
    import app.main; print(runtime
                          ^
SyntaxError: '(' was never closed
[FAIL] runtime import smoke failed
```

已改为外层双引号、内层单引号：

```powershell
docker run --rm $fullTag python -c "import app.main; print('runtime import ok')"
```

复跑输出（构建层命中缓存，节选）：

```txt
[1/2] building goalroute-backend:4eee31f12488ea1dfbfbf4739bebf0f1a8322033 and goalroute-backend:4eee31f
...
=> naming to docker.io/library/goalroute-backend:4eee31f12488ea1dfbfb
=> naming to docker.io/library/goalroute-backend:4eee31f
[2/2] smoke import goalroute-backend:4eee31f12488ea1dfbfbf4739bebf0f1a8322033
runtime import ok
[ok] runtime image tagged with git SHA 4eee31f
```

## 4. 边界

- 两个标签只在本机存在，没有推到任何 registry。
- 构建缓存会导致快速完成；镜像内容由 Dockerfile 与构建上下文决定，标签绑定的是构建时的 HEAD。
- 没有做镜像签名、CVE 扫描或部署切流；生产/共享仍 BLOCK。
- 运行栈未动，核心容器保持原状态。
