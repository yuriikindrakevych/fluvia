import { createState } from "ags"
import { execAsync } from "ags/process"
import { accounts, current, openBrowser, switchTo } from "./accounts"
import { t } from "./i18n"
import * as niri from "./niri"
import { read, write } from "./settings"

export type Project = {
    name: string
    path: string
    ready: boolean
    running: boolean
    url: string | null
}

export const templates = { laravel: "Laravel", wordpress: "WordPress", drupal: "Drupal", node: "Node.js" }

const [projects, setProjects] = createState<Project[]>([])
/** Проєкти, з якими зараз щось робиться: перший запуск завантажує образи й триває хвилини */
const [busy, setBusy] = createState<string[]>([])
export { projects, busy }

/** Проєкт пам'ятає акаунт, у якому його відкрили вперше */
const owners = read<Record<string, string>>("projects", {})

export const refresh = () =>
    execAsync(["project", "list", "--json"])
        .then((output) => setProjects(JSON.parse(output)))
        .catch(console.error)

const notify = (title: string, text: string) =>
    execAsync(["notify-send", `--app-name=${t.projects}`, "--", title, text]).catch(console.error)

/** Окрема служба: перезапуск оболонки не має обривати запуск проєкту */
async function run(name: string, done: string, ...command: string[]) {
    if (busy.peek().includes(name)) return
    setBusy((all) => [...all, name])
    try {
        const unit = `--unit=project-${name}`
        await execAsync([
            ...["systemd-run", "--user", "--quiet", "--collect", "--wait", "--property=KillMode=process"],
            ...[unit, "project", ...command],
        ])
        notify(name, done)
    } catch (error) {
        console.error(error)
        notify(name, t.projectFailed(command.join(" ")))
    }
    setBusy((all) => all.filter((other) => other !== name))
    await refresh()
}

export const start = (project: Project) => run(project.name, t.projectStarted, "start", project.name)
export const stop = (project: Project) => run(project.name, t.projectStopped, "stop", project.name)
export const create = (template: string, name: string) =>
    run(name, t.projectCreated, "new", template, name)
export const clone = (url: string, name: string) => run(name, t.projectCloned, "clone", url, name)

export const slug = (text: string) =>
    text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")

export async function openSite({ name, url }: Project) {
    if (!url) return
    const owner = accounts.peek().some(({ id }) => id === owners[name]) ? owners[name] : current.peek()
    if (owners[name] !== owner) {
        owners[name] = owner
        write("projects", owners)
    }
    if (owner !== current.peek()) await switchTo(owner, false)
    await openBrowser(url)
}

export const openTerminal = ({ path }: Project) =>
    niri.spawn("alacritty", "--working-directory", path)

export const openEditor = ({ path }: Project) =>
    niri.spawn("flatpak", "run", "com.jetbrains.PhpStorm", path)
