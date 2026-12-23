import Gdk from "gi://Gdk?version=4.0"
import Gio from "gi://Gio?version=2.0"
import GioUnix from "gi://GioUnix?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import { createComputed, For } from "ags"
import * as niri from "./niri"

const icons = new Map<string, Gio.Icon>()

function findIcon(appId: string): Gio.Icon {
    const known = icons.get(appId)
    if (known) return known

    const apps = Gio.AppInfo.get_all() as GioUnix.DesktopAppInfo[]
    const icon = (
        apps.find((app) => app.get_id()?.toLowerCase() === `${appId.toLowerCase()}.desktop`) ??
        apps.find((app) => app.get_startup_wm_class?.() === appId)
    )?.get_icon()
    if (!icon) return Gio.ThemedIcon.new("application-x-executable-symbolic")
    icons.set(appId, icon)
    return icon
}

/** Відкриті вікна з усіх просторів монітора: клік переходить до вікна, середня кнопка закриває */
export default function Taskbar({ output }: { output: string }) {
    let shown: number[] = []

    const ids = createComputed(() => {
        const places = new Map(
            niri.workspaces().filter((w) => w.output === output).map((w) => [w.id, w.idx]),
        )
        const place = (w: niri.Window) => {
            const [column, row] = w.layout.pos_in_scrolling_layout ?? [Infinity, w.id]
            return [places.get(w.workspace_id!)!, column, row]
        }
        const next = niri
            .windowList()
            .filter((w) => w.workspace_id !== null && places.has(w.workspace_id))
            .map((w) => ({ id: w.id, place: place(w) }))
            .sort((a, b) => {
                const i = a.place.findIndex((value, n) => value !== b.place[n])
                return i < 0 ? 0 : a.place[i] < b.place[i] ? -1 : 1
            })
            .map((w) => w.id)
        // Той самий масив, якщо порядок не змінився: інакше кнопки блимали б від кожної зміни заголовка
        if (next.join() !== shown.join()) shown = next
        return shown
    })

    return (
        <box class="taskbar" visible={ids((all) => all.length > 0)}>
            <For each={ids}>
                {(id) => {
                    const window = niri.windowList((all) => all.find((w) => w.id === id))
                    const className = createComputed(() =>
                        [
                            niri.focused() === id ? "active" : "",
                            window()?.is_urgent ? "urgent" : "",
                        ].join(" "),
                    )

                    return (
                        <button
                            class={className}
                            tooltipText={window((w) => w?.title ?? "")}
                            onClicked={() => niri.focusWindow(id)}
                        >
                            <Gtk.GestureClick
                                button={Gdk.BUTTON_MIDDLE}
                                onReleased={() => niri.closeWindow(id)}
                            />
                            <image gicon={window((w) => findIcon(w?.app_id ?? ""))} pixelSize={20} />
                        </button>
                    )
                }}
            </For>
        </box>
    )
}
