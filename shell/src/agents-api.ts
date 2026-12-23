import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"

/** Спільне для служби агентів, оболонки й конектора */
export type AgentState = "preparing" | "working" | "waiting" | "paused" | "done" | "failed" | "finished"

export type Agent = {
    id: string
    project: string
    task: string
    state: AgentState
    /** Що агент робить зараз */
    action: string
    /** Зайняті ядра й гігабайти */
    cpu: number
    memory: number
    cpuLimit: number
    memoryLimit: number
    started: number
    processes: { pid: number; command: string }[]
}

export const profiles = {
    light: { cpu: 2, memory: 4 },
    standard: { cpu: 4, memory: 8 },
    heavy: { cpu: 8, memory: 16 },
}
export type Profile = keyof typeof profiles

export const BUS = "io.fluvia.Agents"
export const PATH = "/io/fluvia/Agents"
export const INTERFACE = `
<node>
  <interface name="${BUS}">
    <method name="List"><arg type="s" direction="out"/></method>
    <method name="Ready"><arg type="b" direction="out"/></method>
    <method name="Start">
      <arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/>
      <arg type="s" direction="out"/>
    </method>
    <method name="Pause"><arg type="s" direction="in"/></method>
    <method name="Resume"><arg type="s" direction="in"/></method>
    <method name="Stop"><arg type="s" direction="in"/></method>
    <method name="Limit">
      <arg type="s" direction="in"/><arg type="d" direction="in"/><arg type="d" direction="in"/>
    </method>
    <method name="Kill"><arg type="s" direction="in"/><arg type="i" direction="in"/></method>
    <method name="Logs"><arg type="s" direction="in"/><arg type="s" direction="out"/></method>
    <signal name="Changed"><arg type="s"/></signal>
  </interface>
</node>`

/** Виклик служби. Перший агент збирає образ, тому часу на відповідь не обмежуємо */
export function call<T = string>(method: string, signature?: string, args: unknown[] = []): Promise<T> {
    const parameters = signature ? new GLib.Variant(signature as any, args as any) : null
    return new Promise((resolve, reject) =>
        Gio.DBus.session.call(
            ...([BUS, PATH, BUS, method, parameters, null, Gio.DBusCallFlags.NONE, 2 ** 31 - 1, null] as const),
            (connection, result) => {
                try {
                    resolve((connection!.call_finish(result).recursiveUnpack() as unknown[])[0] as T)
                } catch (error) {
                    reject(error)
                }
            },
        ),
    )
}
