import GLib from "gi://GLib?version=2.0"

const directory = `${GLib.get_user_config_dir()}/fluvia`

export function read<T>(name: string, fallback: T): T {
    try {
        const [, bytes] = GLib.file_get_contents(`${directory}/${name}.json`)
        return { ...fallback, ...JSON.parse(new TextDecoder().decode(bytes)) }
    } catch {
        return fallback
    }
}

export function write(name: string, value: unknown) {
    GLib.mkdir_with_parents(directory, 0o700)
    GLib.file_set_contents(`${directory}/${name}.json`, JSON.stringify(value, null, 2))
}

export type Settings = { language: "uk" | "en"; theme: "dark" | "light" }

export const settings = read<Settings>("settings", { language: "uk", theme: "dark" })

export function change(value: Partial<Settings>) {
    Object.assign(settings, value)
    write("settings", settings)
}
