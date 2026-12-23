import AstalApps from "gi://AstalApps?version=0.1"
import Gdk from "gi://Gdk?version=4.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createComputed, createState, For } from "ags"
import { openBrowser } from "./accounts"
import { t } from "./i18n"
import * as niri from "./niri"
import Popup, { close } from "./popup"

const LIMIT = 6

// Назви програм латинські, а розкладка часто українська: "сркщьу" означає "chrome"
const UA = "йцукенгшщзхїфівапролджєячсмитьбю"
const US = "qwertyuiop[]asdfghjkl;'zxcvbnm,."
const toLatin = (text: string) =>
    [...text.toLowerCase()].map((char) => US[UA.indexOf(char)] ?? char).join("")

export default function Launcher() {
    const apps = new AstalApps.Apps()
    const [results, setResults] = createState<AstalApps.Application[]>([])
    const [selected, setSelected] = createState(0)
    let entry: Gtk.Entry

    function search(text: string) {
        const query = text.trim()
        let found = apps.fuzzy_query(query)
        if (found.length === 0) found = apps.fuzzy_query(toLatin(query))
        setResults(found.slice(0, LIMIT))
        setSelected(0)
    }

    function launch(application?: AstalApps.Application) {
        if (!application) return
        close()
        application.frequency += 1
        if (application.entry === "google-chrome.desktop") openBrowser()
        else niri.spawn("gio", "launch", application.app.get_filename()!)
    }

    function onKey(key: number) {
        const count = results.peek().length
        const step = { [Gdk.KEY_Up]: -1, [Gdk.KEY_Down]: 1 }[key]
        if (!step || count === 0) return false
        setSelected((index) => (index + step + count) % count)
        return true
    }

    return (
        <Popup
            name="launcher"
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.END}
            onShow={() => {
                entry.text = ""
                search("")
                entry.grab_focus()
            }}
        >
            <box class="launcher" orientation={Gtk.Orientation.VERTICAL} widthRequest={640}>
                <box class="card list" orientation={Gtk.Orientation.VERTICAL}>
                    <label class="empty" visible={results((r) => r.length === 0)} label={t.nothing} />
                    <For each={results}>
                        {(application, index) => (
                            <button
                                class={createComputed(() => (index() === selected() ? "row selected" : "row"))}
                                focusable={false}
                                onClicked={() => launch(application)}
                            >
                                <box spacing={14}>
                                    <image
                                        iconName={application.iconName || "application-x-executable-symbolic"}
                                        pixelSize={28}
                                    />
                                    <label label={application.name} />
                                    <label
                                        class="soft"
                                        hexpand
                                        xalign={1}
                                        label={application.description ?? ""}
                                        ellipsize={Pango.EllipsizeMode.END}
                                        maxWidthChars={36}
                                    />
                                </box>
                            </button>
                        )}
                    </For>
                </box>
                <entry
                    $={(self) => (entry = self)}
                    class="ask"
                    placeholderText={t.ask}
                    onNotifyText={({ text }) => search(text)}
                    onActivate={() => launch(results.peek()[selected.peek()])}
                >
                    <Gtk.EventControllerKey
                        propagationPhase={Gtk.PropagationPhase.CAPTURE}
                        onKeyPressed={(_, key) => onKey(key)}
                    />
                </entry>
            </box>
        </Popup>
    )
}
