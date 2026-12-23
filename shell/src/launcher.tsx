import AstalApps from "gi://AstalApps?version=0.1"
import Gdk from "gi://Gdk?version=4.0"
import GLib from "gi://GLib?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createComputed, createState, For } from "ags"
import { openBrowser, wakeMain } from "./accounts"
import * as agents from "./agents"
import * as assistant from "./assistant"
import { t } from "./i18n"
import * as niri from "./niri"
import Popup, { close } from "./popup"
import { projects, refresh } from "./projects"

const LIMIT = 6

// Назви програм латинські, а розкладка часто українська: "сркщьу" означає "chrome"
const UA = "йцукенгшщзхїфівапролджєячсмитьбю"
const US = "qwertyuiop[]asdfghjkl;'zxcvbnm,."
const toLatin = (text: string) =>
    [...text.toLowerCase()].map((char) => US[UA.indexOf(char)] ?? char).join("")

/** stays: рядок запиту лишається відкритим */
type Row = { title: string; detail: string; icon: string; stays?: boolean; run: () => void }

export default function Launcher() {
    const apps = new AstalApps.Apps()
    const [results, setResults] = createState<Row[]>([])
    const [selected, setSelected] = createState(0)
    const talking = assistant.messages((all) => all.length > 0)
    let entry: Gtk.Entry
    let scroll: Gtk.ScrolledWindow

    const toRow = (application: AstalApps.Application): Row => ({
        title: application.name,
        detail: application.description ?? "",
        icon: application.iconName || "application-x-executable-symbolic",
        run: () => void launch(application),
    })

    async function launch(application: AstalApps.Application) {
        application.frequency += 1
        if (application.entry === "google-chrome.desktop") openBrowser()
        else {
            // Вебпрограми живуть у Chrome основного акаунта, а він може бути заморожений
            if (application.executable.includes("google-chrome")) await wakeMain()
            await niri.spawn("gio", "launch", application.app.get_filename()!)
        }
    }

    /** «проєкт: завдання» запускає агента в цьому проєкті */
    function agentRow(text: string): Row[] {
        const [, name, task] = text.match(/^([^\s:]+):\s*(.*)$/s) ?? []
        const project = projects.peek().find((project) => [name, toLatin(name ?? "")].includes(project.name))
        if (!project) return []
        const run = () => void agents.start(project.name, task).catch(console.error)
        return [{ title: t.startAgent(project.name), detail: task, icon: "system-run-symbolic", run }]
    }

    function search(text: string) {
        const query = text.trim()
        const agent = agentRow(query)
        let found = apps.fuzzy_query(query)
        if (found.length === 0) found = apps.fuzzy_query(toLatin(query))
        const ask: Row = {
            title: t.askClaude,
            detail: query,
            icon: "user-available-symbolic",
            stays: true,
            run: () => {
                entry.text = ""
                void assistant.ask(query)
            },
        }
        const programs = agent.length > 0 ? [] : found.slice(0, LIMIT).map(toRow)
        // Довгий запит є запитанням, а не назвою програми
        const question = query.split(/\s+/).length > 2 || query.endsWith("?")
        const rows = question ? [ask, ...programs] : query ? [...programs, ask] : programs
        setResults([...agent, ...rows])
        setSelected(0)
    }

    function choose(row?: Row) {
        const text = entry.text.trim()
        if (talking.peek()) {
            if (!text || assistant.thinking.peek()) return
            entry.text = ""
            return void assistant.ask(text)
        }
        if (!row) return
        if (!row.stays) close()
        row.run()
    }

    function onKey(key: number) {
        const count = results.peek().length
        const step = { [Gdk.KEY_Up]: -1, [Gdk.KEY_Down]: 1 }[key]
        if (!step || count === 0 || talking.peek()) return false
        setSelected((index) => (index + step + count) % count)
        return true
    }

    // Відповідь росте знизу, тому тримаємо видимим її кінець
    assistant.messages.subscribe(() =>
        GLib.idle_add(GLib.PRIORITY_LOW, () => {
            const { vadjustment } = scroll
            vadjustment.value = vadjustment.upper
            return GLib.SOURCE_REMOVE
        }),
    )

    return (
        <Popup
            name="launcher"
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.END}
            onShow={() => {
                refresh()
                entry.text = ""
                search("")
                entry.grab_focus()
            }}
            onHide={assistant.reset}
        >
            <box class="launcher" orientation={Gtk.Orientation.VERTICAL} widthRequest={640}>
                <box class="card" visible={talking} orientation={Gtk.Orientation.VERTICAL} spacing={12}>
                    <scrolledwindow
                        $={(self) => (scroll = self)}
                        hscrollbarPolicy={Gtk.PolicyType.NEVER}
                        propagateNaturalHeight
                        maxContentHeight={440}
                    >
                        <box orientation={Gtk.Orientation.VERTICAL} spacing={12}>
                            <For each={assistant.messages((all) => all.map((_, index) => index))}>
                                {(index) => {
                                    const message = assistant.messages((all) => all[index])
                                    return (
                                        <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                                            <label
                                                class="soft"
                                                xalign={0}
                                                wrap
                                                wrapMode={Pango.WrapMode.WORD_CHAR}
                                                maxWidthChars={60}
                                                label={message((m) => m?.question ?? "")}
                                            />
                                            <label
                                                xalign={0}
                                                wrap
                                                selectable
                                                focusable={false}
                                                wrapMode={Pango.WrapMode.WORD_CHAR}
                                                maxWidthChars={60}
                                                label={message((m) => m?.answer || t.thinking)}
                                            />
                                        </box>
                                    )
                                }}
                            </For>
                        </box>
                    </scrolledwindow>
                    <button
                        class="pill-button primary"
                        halign={Gtk.Align.START}
                        visible={assistant.messages((all) => all[all.length - 1]?.failed ?? false)}
                        onClicked={() => {
                            close()
                            assistant.login()
                        }}
                    >
                        <label label={t.claudeLogin} />
                    </button>
                </box>
                <box class="card list" visible={talking((value) => !value)} orientation={Gtk.Orientation.VERTICAL}>
                    <For each={results}>
                        {(row, index) => (
                            <button
                                class={createComputed(() => (index() === selected() ? "row selected" : "row"))}
                                focusable={false}
                                onClicked={() => choose(row)}
                            >
                                <box spacing={14}>
                                    <image iconName={row.icon} pixelSize={28} />
                                    <label label={row.title} />
                                    <label
                                        class="soft"
                                        hexpand
                                        xalign={1}
                                        label={row.detail}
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
                    placeholderText={talking((value) => (value ? t.continueDialog : t.ask))}
                    onNotifyText={({ text }) => search(text)}
                    onActivate={() => choose(results.peek()[selected.peek()])}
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
