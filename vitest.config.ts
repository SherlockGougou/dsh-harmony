import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // 进程树、HDC 和构建适配器测试都会启动真实子进程；并行文件会互相抢占
    // 调度时间，导致等待 pid/超时窗口的测试偶发失败。
    fileParallelism: false,
    testTimeout: 20_000,
  },
})
