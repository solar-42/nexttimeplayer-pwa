/// <reference lib="webworker" />
// injectManifest 注入点：workbox-build 在 SW 源文件缺少该引用时直接报错（而非告警），
// 且 Rollup/esbuild 会摇掉无副作用语句，故用全局赋值保留引用。T2 全量替换本文件。
self.__NTP_PRECACHE_MANIFEST__ = self.__WB_MANIFEST;
export {};
