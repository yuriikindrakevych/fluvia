import Gio from "gi://Gio?version=2.0"
import { createState } from "ags"
import { Agent, BUS, call, PATH, Profile } from "./agents-api"
import * as niri from "./niri"
import { read, write } from "./settings"

const [agents, setAgents] = createState<Agent[]>([])
export { agents }

const saved = read<{ profile: Profile }>("agent-profile", { profile: "light" })
const [profile, setProfile] = createState(saved.profile)
export { profile }

export function chooseProfile(value: Profile) {
    setProfile(value)
    write("agent-profile", { profile: value })
}

/** Служба шле зміни сама. Запускати її заради порожнього списку не треба: це зайва пам'ять */
export function watch() {
    Gio.DBus.session.signal_subscribe(
        ...([BUS, BUS, "Changed", PATH, null, Gio.DBusSignalFlags.NONE] as const),
        (...args) => setAgents(JSON.parse((args[5].deepUnpack() as [string])[0])),
    )
    Gio.bus_watch_name(
        ...([Gio.BusType.SESSION, BUS, Gio.BusNameWatcherFlags.NONE] as const),
        () => call("List").then((list) => setAgents(JSON.parse(list))).catch(console.error),
        () => setAgents([]),
    )
}

const terminal = (...command: string[]) => niri.spawn("alacritty", "--command", ...command)

/** Розмова з агентом. Без sig-proxy закрите вікно зупиняло б і агента */
export const open = ({ id }: Agent) => terminal("podman", "attach", "--sig-proxy=false", "--detach-keys=", id)

export async function start(project: string, task: string) {
    if (!(await call<boolean>("Ready"))) return terminal("/usr/libexec/agents", "login")
    await call("Start", "(sss)", [project, profile.peek(), task])
}

const quiet = (promise: Promise<unknown>) => promise.catch(console.error)

export const pause = ({ id }: Agent) => quiet(call("Pause", "(s)", [id]))
export const resume = ({ id }: Agent) => quiet(call("Resume", "(s)", [id]))
export const stop = ({ id }: Agent) => quiet(call("Stop", "(s)", [id]))
export const kill = ({ id }: Agent, pid: number) => quiet(call("Kill", "(si)", [id, pid]))
export const limit = ({ id }: Agent, cpu: number, memory: number) =>
    quiet(call("Limit", "(sdd)", [id, cpu, memory]))
