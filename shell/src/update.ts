import { createState } from "ags"
import { monitorFile, readFile } from "ags/file"
import { execAsync } from "ags/process"
import { t } from "./i18n"

type State = "idle" | "running" | "ready" | "current" | "failed"

// Сюди пише служба fluvia-update. Після перезавантаження файлу немає
const FILE = "/run/fluvia-update/state"

function read(): State {
    try {
        return (readFile(FILE).trim() as State) || "idle"
    } catch {
        return "idle"
    }
}

const [state, setState] = createState<State>(read())
export { state }

const messages: Partial<Record<State, string>> = { ready: t.updateReadyHint, failed: t.updateFailedHint }

function apply(next: State) {
    const previous = state.peek()
    if (next === previous || next === "idle") return
    setState(next)
    // Завантаження триває хвилини, і панель до того часу вже закрита
    const message = messages[next]
    if (previous === "running" && message) {
        execAsync(["notify-send", `--app-name=${t.update}`, t[next], message]).catch(console.error)
    }
}

// Потрібно, якщо оболонка перезапустилася посеред завантаження
try {
    monitorFile(FILE, () => apply(read()))
} catch (error) {
    console.error(error)
}

export function update() {
    if (state.peek() === "running") return
    setState("running")
    // systemctl чекає, доки служба завершиться
    execAsync(["systemctl", "start", "--no-ask-password", "fluvia-update.service"])
        .then(() => apply(read()))
        .catch((error) => {
            console.error(error)
            apply("failed")
        })
}
