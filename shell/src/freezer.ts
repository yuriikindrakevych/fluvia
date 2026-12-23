import GLib from "gi://GLib?version=2.0"
import { execAsync } from "ags/process"

const decode = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])

/** Група процесів Chrome: її створює niri, а потім сам Chrome. Чужих не чіпаємо, у них може бути щось іще */
function scopeOf(pid: number): string | null {
    try {
        const path = decode(`/proc/${pid}/cgroup`).trim().split("::")[1]
        return /\/app-[^/]*chrom[^/]*\.scope$/i.test(path) ? path : null
    } catch {
        return null
    }
}

export function isFrozen(pid: number): boolean {
    const scope = scopeOf(pid)
    try {
        return scope !== null && /^frozen 1$/m.test(decode(`/sys/fs/cgroup${scope}/cgroup.events`))
    } catch {
        return false
    }
}

async function systemctl(verb: "freeze" | "thaw", pid: number) {
    const unit = scopeOf(pid)?.split("/").pop()
    if (unit) await execAsync(["systemctl", "--user", verb, "--", unit])
}

export const freeze = (pid: number) => systemctl("freeze", pid)
export const thaw = (pid: number) => systemctl("thaw", pid)
