import Gdk from "gi://Gdk?version=4.0"
import Gtk from "gi://Gtk?version=4.0"
import { createComputed, createState, For } from "ags"
import { accounts, add, current, email, switchTo, togglePinned } from "./accounts"
import { t } from "./i18n"
import Popup, { close } from "./popup"

type Row = { key: string; name: string; detail: string; icon: string; pinned?: boolean; run: () => void }

export default function AccountSwitcher() {
    const [rows, setRows] = createState<Row[]>([])
    const [selected, setSelected] = createState(0)
    let entry: Gtk.Entry

    function search(text: string) {
        const name = text.trim()
        const query = name.toLowerCase()
        const all = accounts.peek()
        const found = all
            .map(({ id, name, pinned }) => ({
                pinned: Boolean(pinned),
                key: id,
                name,
                detail: email(id),
                icon: id === current.peek() ? "object-select-symbolic" : "avatar-default-symbolic",
                run: () => void switchTo(id),
            }))
            .filter((row) => `${row.name} ${row.detail}`.toLowerCase().includes(query))

        if (query && !all.some((account) => account.name.toLowerCase() === query))
            found.push({
                key: "add",
                name: t.addAccount(name),
                detail: "",
                icon: "list-add-symbolic",
                run: () => void add(name),
            })

        setRows(found)
        // Без пошуку одразу пропонуємо наступний акаунт: перемикання двома клавішами
        const active = found.findIndex((row) => row.key === current.peek())
        setSelected(query || found.length < 2 ? 0 : (active + 1) % found.length)
    }

    function choose(row?: Row) {
        if (!row) return
        close()
        row.run()
    }

    function onKey(key: number) {
        const count = rows.peek().length
        const step = { [Gdk.KEY_Up]: -1, [Gdk.KEY_Down]: 1, [Gdk.KEY_Tab]: 1 }[key]
        if (!step || count === 0) return false
        setSelected((index) => (index + step + count) % count)
        return true
    }

    return (
        <Popup
            name="accounts"
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            onShow={() => {
                entry.text = ""
                search("")
                entry.grab_focus()
            }}
        >
            <box class="card list" orientation={Gtk.Orientation.VERTICAL} widthRequest={480}>
                <entry
                    $={(self) => (entry = self)}
                    class="field"
                    placeholderText={t.findAccount}
                    onNotifyText={({ text }) => search(text)}
                    onActivate={() => choose(rows.peek()[selected.peek()])}
                >
                    <Gtk.EventControllerKey
                        propagationPhase={Gtk.PropagationPhase.CAPTURE}
                        onKeyPressed={(_, key) => onKey(key)}
                    />
                </entry>
                <For each={rows}>
                    {(row, index) => (
                        <box
                            class={createComputed(() =>
                                index() === selected() ? "row split selected" : "row split",
                            )}
                            spacing={4}
                        >
                            <button class="main" hexpand focusable={false} onClicked={() => choose(row)}>
                                <box spacing={14}>
                                    <image iconName={row.icon} pixelSize={18} />
                                    <label label={row.name} />
                                    <label class="soft" hexpand xalign={1} label={row.detail} />
                                </box>
                            </button>
                            {row.pinned !== undefined && (
                                <button
                                    class={row.pinned ? "round active" : "round"}
                                    focusable={false}
                                    valign={Gtk.Align.CENTER}
                                    tooltipText={t.alwaysActive}
                                    onClicked={() => {
                                        togglePinned(row.key)
                                        search(entry.text)
                                    }}
                                >
                                    <image iconName="view-pin-symbolic" />
                                </button>
                            )}
                        </box>
                    )}
                </For>
            </box>
        </Popup>
    )
}
