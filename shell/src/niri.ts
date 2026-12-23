import { createState } from "ags"
import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"

export type Workspace = {
    id: number
    idx: number
    name: string | null
    output: string | null
    is_urgent: boolean
    is_active: boolean
    is_focused: boolean
    active_window_id: number | null
}

export type Window = {
    id: number
    pid: number | null
    focus_timestamp: { secs: number; nanos: number } | null
    title: string | null
    app_id: string | null
    workspace_id: number | null
    is_focused: boolean
    is_urgent: boolean
    layout: { pos_in_scrolling_layout: [number, number] | null }
}

const [workspaces, setWorkspaces] = createState<Workspace[]>([])
const [title, setTitle] = createState("")
const [layouts, setLayouts] = createState<{ names: string[]; current_idx: number }>({
    names: [],
    current_idx: 0,
})

const [windowList, setWindowList] = createState<Window[]>([])
const [focused, setFocused] = createState<number | null>(null)

export { workspaces, title, layouts, windowList, focused }

/** niri віддає повні назви: "English (US)", "Ukrainian" */
export const layoutName = layouts(({ names, current_idx }) => {
    const name = names[current_idx] ?? ""
    return name.startsWith("Ukrainian") ? "UA" : name.slice(0, 2).toUpperCase()
})

export const windows = new Map<number, Window>()
let focusedId: number | null = null

function update() {
    setWindowList([...windows.values()])
    setFocused(focusedId)
    const window = focusedId === null ? undefined : windows.get(focusedId)
    setTitle(window?.title ?? "")
}

const handlers: Record<string, (event: any) => void> = {
    WorkspacesChanged: (e: { workspaces: Workspace[] }) =>
        setWorkspaces([...e.workspaces].sort((a, b) => a.idx - b.idx)),

    WorkspaceActivated: (e: { id: number; focused: boolean }) =>
        setWorkspaces((all) => {
            const output = all.find((w) => w.id === e.id)?.output
            return all.map((w) => ({
                ...w,
                is_active: w.output === output ? w.id === e.id : w.is_active,
                is_focused: e.focused ? w.id === e.id : w.is_focused,
            }))
        }),

    WorkspaceUrgencyChanged: (e: { id: number; urgent: boolean }) =>
        setWorkspaces((all) =>
            all.map((w) => (w.id === e.id ? { ...w, is_urgent: e.urgent } : w)),
        ),

    WindowsChanged: (e: { windows: Window[] }) => {
        windows.clear()
        for (const window of e.windows) windows.set(window.id, window)
        focusedId = e.windows.find((w) => w.is_focused)?.id ?? null
        update()
    },

    WindowOpenedOrChanged: (e: { window: Window }) => {
        windows.set(e.window.id, e.window)
        if (e.window.is_focused) focusedId = e.window.id
        update()
    },

    WindowClosed: (e: { id: number }) => {
        windows.delete(e.id)
        if (focusedId === e.id) focusedId = null
        update()
    },

    WindowFocusChanged: (e: { id: number | null }) => {
        focusedId = e.id
        update()
    },

    WindowFocusTimestampChanged: (e: { id: number; focus_timestamp: Window["focus_timestamp"] }) => {
        const window = windows.get(e.id)
        if (window) window.focus_timestamp = e.focus_timestamp
    },

    WindowUrgencyChanged: (e: { id: number; urgent: boolean }) => {
        const window = windows.get(e.id)
        if (window) windows.set(e.id, { ...window, is_urgent: e.urgent })
        update()
    },

    WindowLayoutsChanged: (e: { changes: [number, Window["layout"]][] }) => {
        for (const [id, layout] of e.changes) {
            const window = windows.get(id)
            if (window) windows.set(id, { ...window, layout })
        }
        update()
    },

    // Без цього після закриття останнього вікна новий простір вважався б зайнятим
    WorkspaceActiveWindowChanged: (e: { workspace_id: number; active_window_id: number | null }) =>
        setWorkspaces((all) =>
            all.map((w) =>
                w.id === e.workspace_id ? { ...w, active_window_id: e.active_window_id } : w,
            ),
        ),

    KeyboardLayoutsChanged: (e) => setLayouts(e.keyboard_layouts),
    KeyboardLayoutSwitched: (e: { idx: number }) =>
        setLayouts((l) => ({ ...l, current_idx: e.idx })),
}

function open(request: unknown) {
    const path = GLib.getenv("NIRI_SOCKET")
    if (!path) throw Error("NIRI_SOCKET is not set")
    const connection = new Gio.SocketClient().connect(
        Gio.UnixSocketAddress.new(path),
        null,
    )
    connection.outputStream.write_all(JSON.stringify(request) + "\n", null)
    return {
        connection,
        input: new Gio.DataInputStream({ baseStream: connection.inputStream }),
    }
}

function readLine(input: Gio.DataInputStream): Promise<string | null> {
    return new Promise((resolve, reject) =>
        input.read_line_async(GLib.PRIORITY_DEFAULT, null, (_, result) => {
            try {
                resolve(input.read_line_finish_utf8(result)[0])
            } catch (error) {
                reject(error)
            }
        }),
    )
}

async function listen() {
    const { connection, input } = open("EventStream")
    try {
        for (let line = await readLine(input); line !== null; line = await readLine(input)) {
            // Нові версії niri додають події, невідомі пропускаємо
            for (const [name, event] of Object.entries(JSON.parse(line)))
                handlers[name]?.(event)
        }
    } finally {
        connection.close(null)
    }
}

export function start() {
    listen()
        .catch((error) => console.error(`niri: ${error}`))
        .finally(() =>
            GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                start()
                return GLib.SOURCE_REMOVE
            }),
        )
}

async function action(value: unknown) {
    try {
        const { connection, input } = open({ Action: value })
        const reply = JSON.parse((await readLine(input)) ?? "{}")
        connection.close(null)
        if (reply.Err) console.error(`niri: ${reply.Err}`)
    } catch (error) {
        console.error(`niri: ${error}`)
    }
}

export const focusWorkspace = (id: number) =>
    action({ FocusWorkspace: { reference: { Id: id } } })

export const focusWindow = (id: number) => action({ FocusWindow: { id } })

export const closeWindow = (id: number) => action({ CloseWindow: { id } })

// Програми запускає niri: інакше перезапуск оболонки закривав би їх разом із нею
export const spawn = (...command: string[]) => action({ Spawn: { command } })

export const quit = () => action({ Quit: { skip_confirmation: true } })

/** Порожній простір у niri завжди є останнім на своєму моніторі */
export async function focusEmptyWorkspace() {
    const all = workspaces.peek()
    const output = all.find((w) => w.is_focused)?.output
    const empty = all.findLast((w) => w.output === output && w.active_window_id === null)
    if (empty) await focusWorkspace(empty.id)
}

export const nextLayout = () => action({ SwitchLayout: { layout: "Next" } })
