import { DevecoCli, type DeviceInfo, type ScreenshotResult } from "./deveco-cli.js"
import { HarmonyError } from "./errors.js"
import { hdcDeviceList, hdcScreenshot, type HdcProbeOptions, type HdcScreenshotInput } from "./hdc.js"

function combine(primary: unknown, fallback: unknown, action: string): HarmonyError {
  const first = primary instanceof Error ? primary.message : String(primary)
  const second = fallback instanceof Error ? fallback.message : String(fallback)
  return new HarmonyError("COMMAND_FAILED", `${action}失败。HDC: ${first}；devecocli: ${second}`)
}

/**
 * 设备列表优先使用本地 HDC；HDC 完全不可用时才尝试 devecocli。
 *
 * HDC 已安装但没有设备时返回空数组，不把“无设备”误判成“未安装”。
 */
export async function listDevicesPreferHdc(options: HdcProbeOptions = {}): Promise<DeviceInfo[]> {
  try {
    return await hdcDeviceList(options)
  } catch (hdcError) {
    try {
      return await new DevecoCli({ env: options.env }).deviceList()
    } catch (cliError) {
      throw combine(hdcError, cliError, "设备列表")
    }
  }
}

/**
 * 截图优先使用本地 HDC；HDC 不可用时回退 devecocli。
 *
 * HDC 的 snapshot_display 产物是 JPEG，因此回退路径会换成 .jpeg 扩展名。
 */
export async function captureScreenshotPreferHdc(
  input: HdcScreenshotInput & { cwd?: string },
): Promise<ScreenshotResult> {
  const hdcInput: HdcScreenshotInput = {
    ...input,
    output: input.output.replace(/\.(png|jpe?g)$/i, ".jpeg"),
  }
  try {
    return await hdcScreenshot(hdcInput)
  } catch (hdcError) {
    try {
      return await new DevecoCli({ cwd: input.cwd, env: input.env }).screenshot({
        device: input.device,
        output: input.output,
      })
    } catch (cliError) {
      throw combine(hdcError, cliError, "截图")
    }
  }
}
