import GLib from "gi://GLib?version=2.0"
import { createState } from "ags"
import { interval } from "ags/time"
import { freeze, isFrozen, thaw } from "./freezer"
import { t } from "./i18n"
import * as niri from "./niri"
import { read, write } from "./settings"

/** pinned: працює завжди, щоб приходили сповіщення пошти й месенджерів */
export type Account = { id: string; name: string; pinned?: boolean }

const MINUTE = 60_000
const FREEZE_AFTER = 5 * MINUTE
const CLOSE_AFTER = 60 * MINUTE

const MAIN = "main"

const saved = read("accounts", {
    current: MAIN,
    accounts: [{ id: MAIN, name: t.mainAccount }] as Account[],
    // Закриті після довгої паузи: наступного разу відновлюємо їхні вкладки
    closed: [] as string[],
})

const [accounts, setAccounts] = createState(saved.accounts)
const [current, setCurrent] = createState(saved.current)

export { accounts, current }

let closed = saved.closed
const save = () => write("accounts", { current: current.peek(), accounts: accounts.peek(), closed })

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

// Окрема тека даних, а не профіль всередині одного Chrome: тоді акаунт має власний процес,
// вікна можна розрізнити, а згодом і заморозити
const directory = (id: string) =>
    id === MAIN
        ? `${GLib.get_user_config_dir()}/google-chrome`
        : `${GLib.get_user_data_dir()}/accounts/${id}`

/** Пошта, з якою користувач увійшов у Chrome цього акаунта */
export function email(id: string): string {
    try {
        const [, bytes] = GLib.file_get_contents(`${directory(id)}/Local State`)
        return JSON.parse(decode(bytes)).profile.info_cache.Default.user_name ?? ""
    } catch {
        return ""
    }
}

function accountOf(window: niri.Window): string | null {
    try {
        if (GLib.file_read_link(`/proc/${window.pid}/exe`) !== "/opt/google/chrome/chrome") return null
        const [, command] = GLib.file_get_contents(`/proc/${window.pid}/cmdline`)
        return decode(command).match(/--user-data-dir=[^\0 ]*\/accounts\/([^\0 /]+)/)?.[1] ?? MAIN
    } catch {
        return null
    }
}

/** Вебпрограми, як-от Drive Code, живуть у тому самому Chrome, але сторінок у них не відкривають */
const isBrowser = (window: niri.Window) => !window.app_id?.startsWith("chrome-")

function lastWindow(id: string, matches: (window: niri.Window) => boolean = () => true) {
    const time = ({ focus_timestamp: f }: niri.Window) => (f ? f.secs + f.nanos / 1e9 : 0)
    return [...niri.windows.values()]
        .filter((window) => matches(window) && accountOf(window) === id)
        .sort((a, b) => time(b) - time(a))[0]
}

/** Відкриває браузер або посилання в поточному акаунті */
export async function openBrowser(url?: string) {
    const id = current.peek()
    const window = lastWindow(id, isBrowser)
    const profile = id === MAIN ? [] : [`--user-data-dir=${directory(id)}`]

    await wake(id)
    if (closed.includes(id)) {
        if (!lastWindow(id)) profile.push("--restore-last-session")
        closed = closed.filter((other) => other !== id)
        save()
    }
    await niri.spawn("google-chrome-stable", ...profile, ...(url ? ["--", url] : []))
    // Посилання відкривається у вікні, що вже є, тому переходимо до нього самі
    if (url && window) await niri.focusWindow(window.id)
}

/** Кожен акаунт живе на своєму просторі, тому вікна попереднього зникають з очей */
export async function switchTo(id: string, open = true) {
    idleSince.set(current.peek(), Date.now())
    setCurrent(id)
    save()
    await wake(id)
    const window = lastWindow(id)
    if (window) return niri.focusWindow(window.id)
    await niri.focusEmptyWorkspace()
    if (open) await openBrowser()
}

export function togglePinned(id: string) {
    setAccounts((all) => all.map((a) => (a.id === id ? { ...a, pinned: !a.pinned } : a)))
    save()
    return wake(id)
}

const idleSince = new Map<string, number>()

/** Процеси браузера цього акаунта. Зазвичай один */
const pids = (id: string) =>
    new Set([...niri.windows.values()].filter((w) => accountOf(w) === id).map((w) => w.pid!))

/** Розморожує акаунт. Без цього Chrome не відповів би ні на клік, ні на запуск нового вікна */
export async function wake(id: string) {
    idleSince.set(id, Date.now())
    for (const pid of pids(id)) if (isFrozen(pid)) await thaw(pid).catch(console.error)
}

export const wakeMain = () => wake(MAIN)

const isVisible = (id: string) => {
    const active = niri.workspaces.peek().filter((w) => w.is_active).map((w) => w.id)
    return [...niri.windows.values()].some((w) => active.includes(w.workspace_id!) && accountOf(w) === id)
}

async function rest() {
    for (const { id, pinned } of accounts.peek()) {
        if (id === current.peek() || pinned || isVisible(id)) {
            idleSince.set(id, Date.now())
            continue
        }
        const idle = Date.now() - (idleSince.get(id) ?? idleSince.set(id, Date.now()).get(id)!)
        for (const pid of pids(id)) {
            if (idle > CLOSE_AFTER) {
                await thaw(pid)
                // Chrome зберігає вкладки й виходить сам
                GLib.spawn_command_line_async(`kill -TERM ${pid}`)
                closed = [...new Set([...closed, id])]
                save()
            } else if (idle > FREEZE_AFTER && !isFrozen(pid)) {
                await freeze(pid)
            }
        }
    }
}

export function start() {
    interval(MINUTE, () => rest().catch(console.error))
    // До вікна можна дійти й повз перемикач: з панелі, Alt+Tab чи огляду
    niri.focused.subscribe(() => {
        const window = niri.windows.get(niri.focused.peek() ?? -1)
        const id = window && accountOf(window)
        if (id && isFrozen(window.pid!)) wake(id)
    })
}

export function add(name: string) {
    const id = Date.now().toString(36)
    setAccounts((all) => [...all, { id, name }])
    return switchTo(id)
}
