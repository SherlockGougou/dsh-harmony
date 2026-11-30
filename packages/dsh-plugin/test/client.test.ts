import { describe, expect, it, vi } from "vitest"
import { apply } from "../src/client/index.js"

type Registration = {
  definition: Record<string, any>
  component: unknown
}

function fixture() {
  const registrations: Registration[] = []
  const slotNames: string[] = []
  const panelDefinitions: Array<Record<string, any>> = []
  const createDrafts = vi.fn(() => [{ id: "draft-1" }])
  const openTabIn = vi.fn()

  const scope = {
    conversation: { createDrafts },
    sidebarRight: { openTabIn },
    sidebarRightTabs: {
      register: (definition: Record<string, any>) => {
        panelDefinitions.push(definition)
        return () => {}
      },
    },
    slots: {
      inject: (name: string, factory: () => () => void) => {
        slotNames.push(name)
        return factory()
      },
      register: (definition: Record<string, any>, component: unknown) => {
        registrations.push({ definition, component })
        return () => {}
      },
    },
    effect: (factory: () => () => void) => {
      factory()
    },
  }
  const injectedServices: string[][] = []
  const ctx = {
    inject: (services: string[], callback: (value: typeof scope) => void) => {
      injectedServices.push(services)
      callback(scope)
      return () => {}
    },
  }

  apply(ctx)
  return { createDrafts, injectedServices, openTabIn, panelDefinitions, registrations, slotNames }
}

describe("DSH Harmony client panel", () => {
  it("registers a right-sidebar panel and header opener instead of the composer dock", () => {
    const { injectedServices, panelDefinitions, registrations, slotNames } = fixture()

    expect(injectedServices).toContainEqual(
      expect.arrayContaining(["slots", "conversation", "sidebarRight", "sidebarRightTabs"]),
    )
    expect(panelDefinitions).toHaveLength(1)
    expect(panelDefinitions[0]).toMatchObject({
      kind: "harmony-device",
      keepMounted: true,
      guide: [expect.objectContaining({ id: "device", order: 30 })],
    })
    expect(slotNames).toEqual([
      "sidebar.right.pane.tab",
      "sidebar.right.pane.tab.title",
      "conversation.session.header.actions",
    ])
    expect(slotNames).not.toContain("conversation.input.dock")
    expect(registrations).toHaveLength(3)
  })

  it("opens the existing panel from the active session header", () => {
    const { openTabIn, registrations } = fixture()
    const header = registrations.find(({ definition }) => (
      definition.name === "conversation.session.header.actions"
    ))
    expect(header).toBeDefined()

    const injected = header!.definition.inject("session-1")
    injected.openPanel()
    expect(openTabIn).toHaveBeenCalledWith("session-1", "harmony-device")
  })

  it("turns a screenshot into a conversation draft attachment", async () => {
    const { createDrafts, registrations } = fixture()
    const body = registrations.find(({ definition }) => definition.name === "sidebar.right.pane.tab")
    expect(body).toBeDefined()

    const injected = body!.definition.inject()
    const file = new File(["png"], "device-1.jpeg", { type: "image/jpeg" })
    await expect(injected.attachScreenshot("session-1", file)).resolves.toEqual(["draft-1"])
    expect(createDrafts).toHaveBeenCalledWith("session-1", [file], true)
  })
})
