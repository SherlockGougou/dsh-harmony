import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  battery: {
    charging: true,
    plugged: true,
    powered: true,
    capacity: 80,
  },
  override: vi.fn(async () => undefined),
  restore: vi.fn(async () => undefined),
  timeout: vi.fn(async () => ({ timeoutMs: 30_000 })),
}))

vi.mock("@dsh-harmony/core", () => ({
  hdcBatteryInfo: vi.fn(async () => ({ ...mocks.battery })),
  hdcOverrideScreenTimeout: mocks.override,
  hdcRestoreScreenTimeout: mocks.restore,
  hdcScreenTimeoutState: mocks.timeout,
}))

import { ChargingAwakeManager } from "../src/charging-awake.js"

beforeEach(() => {
  mocks.battery = {
    charging: true,
    plugged: true,
    powered: true,
    capacity: 80,
  }
  mocks.override.mockClear()
  mocks.restore.mockClear()
  mocks.timeout.mockClear()
  mocks.timeout.mockResolvedValue({ timeoutMs: 30_000 })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("ChargingAwakeManager", () => {
  it("applies the override while charging and restores it after unplugging", async () => {
    const manager = new ChargingAwakeManager({ pollMs: 10 })
    await expect(manager.set("serial-1", true)).resolves.toMatchObject({
      enabled: true,
      active: true,
      charging: true,
    })
    expect(mocks.override).toHaveBeenCalledWith(2_147_483_647, { device: "serial-1" })

    mocks.battery = {
      charging: false,
      plugged: false,
      powered: false,
      capacity: 79,
    }
    await vi.waitFor(() => {
      expect(mocks.restore).toHaveBeenCalledWith({ device: "serial-1" })
    })
    expect((await manager.status("serial-1")).active).toBe(false)
    manager.dispose()
  })

  it("restores when disabled and on disposal", async () => {
    const manager = new ChargingAwakeManager({ pollMs: 10_000 })
    await manager.set("serial-1", true)
    await expect(manager.set("serial-1", false)).resolves.toMatchObject({
      enabled: false,
      active: false,
    })
    expect(mocks.restore).toHaveBeenCalledTimes(1)

    await manager.set("serial-1", true)
    manager.dispose()
    expect(mocks.restore).toHaveBeenCalledTimes(2)
  })

  it("cleans a stale screen-timeout override when the manager was not enabled", async () => {
    mocks.timeout.mockResolvedValueOnce({ timeoutMs: 30_000, overrideMs: 2_147_483_647 })
    const manager = new ChargingAwakeManager()

    await expect(manager.status("serial-1")).resolves.toMatchObject({
      enabled: false,
      active: false,
      charging: true,
    })
    expect(mocks.restore).toHaveBeenCalledWith({ device: "serial-1" })
    manager.dispose()
  })
})
