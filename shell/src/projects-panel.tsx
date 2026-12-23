import Gdk from "gi://Gdk?version=4.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createComputed, createState, For } from "ags"
import { interval, Timer } from "ags/time"
import { t } from "./i18n"
import Popup, { close } from "./popup"
import * as projects from "./projects"

type Row = {
    key: string
    title: string
    icon: string
    detail: string
    project?: projects.Project
    run: () => void
}

const GIT = /^(https?:\/\/|ssh:\/\/|git@)\S+$/

function toRow(project: projects.Project): Row {
    const working = projects.busy.peek().includes(project.name)
    const { running, ready, url } = project
    return {
        // Рядок перемальовується лише тоді, коли змінився його стан
        key: `${project.name} ${working} ${running} ${ready} ${url}`,
        title: project.name,
        icon: running ? "media-record-symbolic" : "folder-symbolic",
        detail: working
            ? t.working
            : running
              ? (url?.replace(/^http:\/\/|\/$/g, "") ?? t.on)
              : ready
                ? t.stopped
                : t.noEnvironment,
        project,
        run: () => {
            if (working) return
            if (!ready) projects.openTerminal(project)
            else if (running) projects.openSite(project)
            else projects.start(project)
        },
    }
}

function creation(text: string): Row[] {
    if (GIT.test(text)) {
        const name = projects.slug(text.replace(/(\.git)?\/?$/, "").split(/[/:]/).pop()!)
        if (!name) return []
        const run = () => void projects.clone(text, name)
        return [{ key: `clone ${name}`, title: t.cloneProject(name), icon: "folder-download-symbolic", detail: "", run }]
    }
    const name = projects.slug(text)
    if (!name || projects.projects.peek().some((project) => project.name === name)) return []
    return Object.entries(projects.templates).map(([template, title]) => ({
        key: `new ${template} ${name}`,
        title: t.newProject(name),
        icon: "list-add-symbolic",
        detail: title,
        run: () => void projects.create(template, name),
    }))
}

function Action({ icon, label, onClicked }: { icon: string; label: string; onClicked: () => void }) {
    return (
        <button class="round" focusable={false} valign={Gtk.Align.CENTER} tooltipText={label} onClicked={onClicked}>
            <image iconName={icon} />
        </button>
    )
}

export default function ProjectsPanel() {
    const [query, setQuery] = createState("")
    const [selected, setSelected] = createState(0)
    let entry: Gtk.Entry
    let timer: Timer | null = null

    const rows = createComputed(() => {
        projects.busy()
        const text = query().trim()
        const all = projects.projects()
        const found = all.filter(({ name }) => name.includes(text.toLowerCase())).map(toRow)
        return text ? [...found, ...creation(text)] : found
    })

    const thenClose = (action: () => void) => () => {
        close()
        action()
    }

    function choose(row?: Row) {
        if (!row) return
        // Під час запуску панель лишається: у ній видно, що відбувається
        if (row.project?.running || row.project?.ready === false) close()
        row.run()
        if (!row.project) entry.text = ""
    }

    function onKey(key: number) {
        const count = rows.peek().length
        const step = { [Gdk.KEY_Up]: -1, [Gdk.KEY_Down]: 1 }[key]
        if (!step || count === 0) return false
        setSelected((index) => (index + step + count) % count)
        return true
    }

    return (
        <Popup
            name="projects"
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            onShow={() => {
                entry.text = ""
                setSelected(0)
                timer = interval(4000, projects.refresh)
                entry.grab_focus()
            }}
            onHide={() => {
                timer?.cancel()
                timer = null
            }}
        >
            <box class="card list" orientation={Gtk.Orientation.VERTICAL} widthRequest={600}>
                <entry
                    $={(self) => (entry = self)}
                    class="field"
                    placeholderText={t.findProject}
                    onNotifyText={({ text }) => {
                        setQuery(text)
                        setSelected(0)
                    }}
                    onActivate={() => choose(rows.peek()[selected.peek()])}
                >
                    <Gtk.EventControllerKey
                        propagationPhase={Gtk.PropagationPhase.CAPTURE}
                        onKeyPressed={(_, key) => onKey(key)}
                    />
                </entry>
                <label class="empty" visible={rows((all) => all.length === 0)} label={t.noProjects} wrap />
                <scrolledwindow
                    visible={rows((all) => all.length > 0)}
                    hscrollbarPolicy={Gtk.PolicyType.NEVER}
                    propagateNaturalHeight
                    maxContentHeight={420}
                >
                    <box orientation={Gtk.Orientation.VERTICAL}>
                        <For each={rows} id={(row) => row.key}>
                            {(row, index) => (
                                <box
                                    class={createComputed(() =>
                                        index() === selected() ? "row split selected" : "row split",
                                    )}
                                    spacing={4}
                                >
                                    <button class="main" hexpand focusable={false} onClicked={() => choose(row)}>
                                        <box spacing={14}>
                                            <image
                                                class={row.project?.running ? "running" : ""}
                                                iconName={row.icon}
                                                pixelSize={18}
                                            />
                                            <label label={row.title} ellipsize={Pango.EllipsizeMode.END} />
                                            <label
                                                class="soft"
                                                hexpand
                                                xalign={1}
                                                label={row.detail}
                                                ellipsize={Pango.EllipsizeMode.END}
                                            />
                                        </box>
                                    </button>
                                    {row.project?.running && (
                                        <Action
                                            icon="media-playback-stop-symbolic"
                                            label={t.stop}
                                            onClicked={() => projects.stop(row.project!)}
                                        />
                                    )}
                                    {row.project && (
                                        <Action
                                            icon="utilities-terminal-symbolic"
                                            label={t.terminal}
                                            onClicked={thenClose(() => projects.openTerminal(row.project!))}
                                        />
                                    )}
                                    {row.project && (
                                        <Action
                                            icon="document-edit-symbolic"
                                            label="PhpStorm"
                                            onClicked={thenClose(() => projects.openEditor(row.project!))}
                                        />
                                    )}
                                </box>
                            )}
                        </For>
                    </box>
                </scrolledwindow>
            </box>
        </Popup>
    )
}
