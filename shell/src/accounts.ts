import GLib from "gi://GLib?version=2.0"
import { createState } from "ags"
import { t } from "./i18n"
import * as niri from "./niri"
import { read, write } from "./settings"

export type Account = { id: string; name: string }

const MAIN = "main"

const saved = read("accounts", {
    current: MAIN,
    accounts: [{ id: MAIN, name: t.mainAccount }] as Account[],
})

const [accounts, setAccounts] = createState(saved.accounts)
const [current, setCurrent] = createState(saved.current)

export { accounts, current }

const save = () => write("accounts", { current: current.peek(), accounts: accounts.peek() })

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

    await niri.spawn("google-chrome-stable", ...profile, ...(url ? ["--", url] : []))
    // Посилання відкривається у вікні, що вже є, тому переходимо до нього самі
    if (url && window) await niri.focusWindow(window.id)
}

/** Кожен акаунт живе на своєму просторі, тому вікна попереднього зникають з очей */
export async function switchTo(id: string) {
    setCurrent(id)
    save()
    const window = lastWindow(id)
    if (window) return niri.focusWindow(window.id)
    await niri.focusEmptyWorkspace()
    await openBrowser()
}

export function add(name: string) {
    const id = Date.now().toString(36)
    setAccounts((all) => [...all, { id, name }])
    return switchTo(id)
}
