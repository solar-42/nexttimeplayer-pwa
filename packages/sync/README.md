# packages/sync

fddm 发布协议 v3 的同步引擎（纯函数，浏览器/Node 通用）：

- `recordHash = sha256_hex(JCS(record))`
- `stateHash = sha256_hex(按 id 升序拼接 "id\trecordHash\n")`
- 快照/增量 gz 校验、整记录 upsert、墓碑处理、暂存→原子切换

与仓库脚本 `scripts/lib/catalog.mjs` 的算法保持一致。详见 [设计规范](../../docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md) 第 4 节。
