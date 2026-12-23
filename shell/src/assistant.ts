import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"
import { createState } from "ags"
import { t } from "./i18n"
import * as niri from "./niri"
import { settings } from "./settings"

/** Запитання до Claude з рядка запиту. Вхід той самий, що в Claude Code */
export type Message = { question: string; answer: string; failed: boolean }

const [messages, setMessages] = createState<Message[]>([])
const [thinking, setThinking] = createState(false)
export { messages, thinking }

let session: string | null = null
let process: Gio.Subprocess | null = null

const directory = `${GLib.get_user_state_dir()}/assistant`
const STYLE =
    settings.language === "uk"
        ? "Відповідай українською, коротко, звичайним текстом без розмітки Markdown."
        : "Answer briefly, in plain text without Markdown."

const update = (change: Partial<Message>) =>
    setMessages((all) => [...all.slice(0, -1), { ...all[all.length - 1], ...change }])

export function reset() {
    process?.force_exit()
    process = null
    session = null
    setThinking(false)
    setMessages([])
}

export const login = () => niri.spawn("alacritty", "--command", "claude")

export async function ask(question: string) {
    if (thinking.peek()) return
    setMessages((all) => [...all, { question, answer: "", failed: false }])
    setThinking(true)
    GLib.mkdir_with_parents(directory, 0o700)

    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE,
    })
    launcher.set_cwd(directory)
    let own: Gio.Subprocess | null = null
    try {
        // Файлів і команд Claude тут не має, лише конектор системи
        own = process = launcher.spawnv([
            ...["claude", "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages"],
            ...["--tools", "", "--allowedTools", "mcp__system", "--append-system-prompt", STYLE],
            ...(session ? ["--resume", session] : []),
        ])
        const input = own.get_stdin_pipe()!
        input.write_all(new TextEncoder().encode(question), null)
        input.close(null)

        const output = new Gio.DataInputStream({ baseStream: own.get_stdout_pipe()! })
        let answer = ""
        let finished = false
        for (let line = await readLine(output); line !== null; line = await readLine(output)) {
            if (process !== own) return
            const event = JSON.parse(line)
            const delta = event.type === "stream_event" && event.event.delta
            if (delta && delta.type === "text_delta") update({ answer: (answer += delta.text) })
            if (event.type !== "result") continue
            finished = true
            if (!event.is_error) session = event.session_id
            update({ answer: event.result || answer || t.claudeFailed, failed: event.is_error })
        }
        if (!finished) throw Error("no result")
    } catch (error) {
        if (process !== own) return
        console.error(error)
        update({ answer: t.claudeFailed, failed: true })
    } finally {
        if (process === own) {
            process = null
            setThinking(false)
        }
    }
}

const readLine = (input: Gio.DataInputStream): Promise<string | null> =>
    new Promise((resolve, reject) =>
        input.read_line_async(GLib.PRIORITY_DEFAULT, null, (_, result) => {
            try {
                resolve(input.read_line_finish_utf8(result)[0])
            } catch (error) {
                reject(error)
            }
        }),
    )
