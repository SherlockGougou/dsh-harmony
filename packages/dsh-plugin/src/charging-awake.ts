import {
  hdcBatteryInfo,
  hdcOverrideScreenTimeout,
  hdcRestoreScreenTimeout,
  hdcScreenTimeoutState,
} from "@dsh-harmony/core"

const DEFAULT_POLL_MS = 15_000
const KEEP_AWAKE_OVERRIDE_MS = 2_147_483_647

export interface ChargingAwakeState {
  device: string
  enabled: boolean
  active: boolean
  charging: boolean
  capacity?: number
  checkedAt?: number
  error?: string
}

export interface ChargingAwakeManagerOptions {
  pollMs?: number
}

interface Entry {
  device: string
  enabled: boolean
  active: boolean
  charging: boolean
  capacity?: number
  checkedAt?: number
  error?: string
  timer?: NodeJS.Timeout
  pending: Promise<void>
  running: boolean
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value)
}

function requiredDevice(device: string): string {
  const value = device.trim()
  if (!value) throw new Error("缺少设备 serial")
  return value
}

/**
 * Keeps the screen awake only while a managed device is connected to power.
 *
 * HarmonyOS exposes no consumer setting for this on current devices, so the
 * manager owns the low-level screen-timeout override and restores it whenever
 * the charger is removed, the switch is turned off, or the plugin unloads.
 */
export class ChargingAwakeManager {
  private readonly entries = new Map<string, Entry>()
  private readonly pollMs: number
  private disposed = false

  constructor(options: ChargingAwakeManagerOptions = {}) {
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS
  }

  async status(rawDevice: string): Promise<ChargingAwakeState> {
    const device = requiredDevice(rawDevice)
    const entry = this.entries.get(device)
    if (entry?.enabled) return this.snapshot(entry)

    const battery = await hdcBatteryInfo({ device })
    let error: string | undefined
    let active = entry?.active ?? false
    try {
      const timeout = await hdcScreenTimeoutState({ device })
      if (timeout.overrideMs !== undefined) {
        await hdcRestoreScreenTimeout({ device })
        active = false
      }
    } catch (value) {
      error = errorMessage(value)
    }
    if (entry && (active || error)) {
      entry.active = active
      entry.charging = battery.powered
      entry.capacity = battery.capacity
      entry.checkedAt = Date.now()
      entry.error = error
      return this.snapshot(entry)
    }
    return {
      device,
      enabled: false,
      active,
      charging: battery.powered,
      ...(battery.capacity === undefined ? {} : { capacity: battery.capacity }),
      checkedAt: Date.now(),
      ...(error === undefined ? {} : { error }),
    }
  }

  async set(rawDevice: string, enabled: boolean): Promise<ChargingAwakeState> {
    const device = requiredDevice(rawDevice)
    if (!enabled) return await this.disable(device)

    const entry = this.entries.get(device) ?? this.create(device)
    entry.enabled = true
    entry.error = undefined
    this.start(entry)
    await this.reconcile(entry)
    return this.snapshot(entry)
  }

  dispose(): void {
    this.disposed = true
    for (const entry of [...this.entries.values()]) {
      if (entry.timer) clearInterval(entry.timer)
      entry.timer = undefined
      if (!entry.running) {
        if (entry.active) {
          void hdcRestoreScreenTimeout({ device: entry.device }).catch(() => undefined)
        }
        continue
      }
      void entry.pending.finally(() => {
        if (entry.active) {
          void hdcRestoreScreenTimeout({ device: entry.device }).catch(() => undefined)
        }
      })
    }
    this.entries.clear()
  }

  private create(device: string): Entry {
    const entry: Entry = {
      device,
      enabled: false,
      active: false,
      charging: false,
      pending: Promise.resolve(),
      running: false,
    }
    this.entries.set(device, entry)
    return entry
  }

  private start(entry: Entry): void {
    if (entry.timer || this.disposed) return
    entry.timer = setInterval(() => { void this.reconcile(entry) }, this.pollMs)
    entry.timer.unref?.()
  }

  private async disable(device: string): Promise<ChargingAwakeState> {
    const entry = this.entries.get(device)
    if (!entry) {
      return {
        device,
        enabled: false,
        active: false,
        charging: (await hdcBatteryInfo({ device })).powered,
      }
    }
    entry.enabled = false
    if (entry.timer) clearInterval(entry.timer)
    entry.timer = undefined
    await entry.pending
    try {
      if (entry.active) {
        await hdcRestoreScreenTimeout({ device })
        entry.active = false
      }
      entry.error = undefined
    } catch (value) {
      entry.error = errorMessage(value)
    }
    entry.checkedAt = Date.now()
    const snapshot = this.snapshot(entry)
    if (!entry.active) this.entries.delete(device)
    return snapshot
  }

  private reconcile(entry: Entry): Promise<void> {
    if (entry.running) return entry.pending
    entry.running = true
    const run = async (): Promise<void> => {
      try {
        if (!entry.enabled || this.disposed) return
        const battery = await hdcBatteryInfo({ device: entry.device })
        if (!entry.enabled || this.disposed) return
        entry.charging = battery.powered
        entry.capacity = battery.capacity
        entry.checkedAt = Date.now()
        if (battery.powered) {
          if (!entry.active) {
            await hdcOverrideScreenTimeout(KEEP_AWAKE_OVERRIDE_MS, { device: entry.device })
            entry.active = true
          }
        } else if (entry.active) {
          await hdcRestoreScreenTimeout({ device: entry.device })
          entry.active = false
        }
        entry.error = undefined
      } catch (value) {
        entry.error = errorMessage(value)
        entry.checkedAt = Date.now()
      } finally {
        entry.running = false
      }
    }
    entry.pending = entry.pending.then(run, run)
    return entry.pending
  }

  private snapshot(entry: Entry): ChargingAwakeState {
    return {
      device: entry.device,
      enabled: entry.enabled,
      active: entry.active,
      charging: entry.charging,
      ...(entry.capacity === undefined ? {} : { capacity: entry.capacity }),
      ...(entry.checkedAt === undefined ? {} : { checkedAt: entry.checkedAt }),
      ...(entry.error === undefined ? {} : { error: entry.error }),
    }
  }
}
