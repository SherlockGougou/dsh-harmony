import { DeviceGlyph, DeviceHeaderAction, DevicePanel, DevicePanelTitle } from "./device-panel.js"

const PANEL_ID = "@dsh-harmony/dsh-plugin/device"
const PANEL_KIND = "harmony-device"

export const name = "dsh-harmony-device-panel"
export const inject = ["slots", "conversation"]

export function apply(ctx: any): void {
  ctx.inject(["slots", "conversation", "sidebarRight", "sidebarRightTabs"], (scope: any) => {
    const conversation = scope.conversation
    const attachScreenshot = async (sessionId: string, file: File) => {
      const drafts = conversation.createDrafts(sessionId, [file], true)
      return drafts.map((draft: { id: string }) => draft.id)
    }

    scope.effect(
      () => scope.sidebarRightTabs.register({
        id: PANEL_ID,
        kind: PANEL_KIND,
        title: () => "HarmonyOS 设备",
        keepMounted: true,
        guide: [{
          id: "device",
          order: 30,
          title: () => "HarmonyOS 设备",
          description: () => "刷新设备画面，保存、复制或附加当前帧",
          icon: DeviceGlyph,
        }],
      }),
      "dsh-harmony: device panel type",
    )

    scope.effect(
      () => scope.slots.inject("sidebar.right.pane.tab", () => scope.slots.register(
        {
          name: "sidebar.right.pane.tab",
          key: PANEL_ID,
          inject: () => ({ attachScreenshot }),
        },
        DevicePanel,
      )),
      "dsh-harmony: device panel body",
    )

    scope.effect(
      () => scope.slots.inject("sidebar.right.pane.tab.title", () => scope.slots.register(
        {
          name: "sidebar.right.pane.tab.title",
          key: PANEL_ID,
        },
        DevicePanelTitle,
      )),
      "dsh-harmony: device panel title",
    )

    scope.effect(
      () => scope.slots.inject("conversation.session.header.actions", () => scope.slots.register(
        {
          name: "conversation.session.header.actions",
          id: "dsh-harmony-device",
          order: 30,
          inject: (sessionId: string) => ({
            openPanel: () => { scope.sidebarRight.openTabIn(sessionId, PANEL_KIND) },
          }),
        },
        DeviceHeaderAction,
      )),
      "dsh-harmony: device panel opener",
    )
  })
}
