import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"
import Secret from "gi://Secret?version=1"
import GioUnix from "gi://GioUnix?version=2.0"
import system from "system"
import { execAsync } from "ags/process"
import { Agent, BUS, call, INTERFACE, PATH, Profile, profiles } from "./agents-api"
import { t } from "./i18n"
import { read, write } from "./settings"

/**
 * Служба агентів. Запускається, коли потрібна, і закривається, коли агентів немає.
 * agents — сама служба, agents login — вхід, agents mcp — конектор системи для Claude
 */
const IMAGE = "localhost/agent"
const SOURCE = "/usr/share/fluvia/agent"
const LABEL = "desktop.agent"
const GB = 1024 ** 3
const TICK = 2
const IDLE_TICKS = 30

const cores = GLib.get_num_processors()
const cpuCeiling = Math.max(1, Math.floor(cores * 0.75))
const memoryCeiling = Math.floor((Number(text("/proc/meminfo").match(/\d+/)![0]) / 1024 ** 2) * 0.7 * 10) / 10

const stateOf = (id: string) => `${GLib.get_user_state_dir()}/agents/${id}`
const homeOf = (project: string) => `${GLib.get_user_data_dir()}/agents/${project}`

function text(path: string): string {
    return new TextDecoder().decode(GLib.file_get_contents(path)[1])
}

function lines(path: string): string[] {
    try {
        return text(path).split("\n").filter(Boolean)
    } catch {
        return []
    }
}

/** Значення з файлу cgroup виду «ключ число» */
const field = (path: string, key: string) =>
    Number(lines(path).find((line) => line.startsWith(`${key} `))?.split(" ")[1] ?? 0)

const schema = Secret.Schema.new("io.fluvia.Agents", Secret.SchemaFlags.NONE, {
    service: Secret.SchemaAttributeType.STRING,
})
const attributes = { service: "claude" }

type Tracked = Agent & { group: string; usage: number; time: number; read: number; hits: number }

const agents = new Map<string, Tracked>()

function notify(agent: Agent, message: string) {
    execAsync(["notify-send", `--app-name=${t.agents}`, "--", agent.project, message]).catch(console.error)
}

const podman = (...args: string[]) => execAsync(["podman", ...args])

/** Перечитує список контейнерів. Навантаження потім беремо прямо з cgroup, без запуску програм */
async function reload() {
    const output = await podman("ps", "--all", "--filter", `label=${LABEL}`, "--format", "json")
    const containers: any[] = JSON.parse(output || "[]")
    const names = containers.map((container) => container.Names[0])
    for (const [id, agent] of agents) if (!names.includes(id) && agent.state !== "preparing") agents.delete(id)

    for (const container of containers) {
        const id = container.Names[0]
        const running = ["running", "paused"].includes(container.State)
        const old = agents.get(id)
        const group = running
            ? `/sys/fs/cgroup${await podman("inspect", "--format", "{{.State.CgroupPath}}", id)}`
            : ""
        const agent: Tracked = {
            id,
            project: container.Labels[LABEL],
            task: container.Labels[`${LABEL}.task`] ?? "",
            state: "working",
            action: "",
            cpu: 0,
            memory: 0,
            cpuLimit: 0,
            memoryLimit: 0,
            started: container.StartedAt,
            processes: [],
            usage: 0,
            time: 0,
            read: 0,
            hits: 0,
            ...old,
            group,
        }
        if (container.State === "paused") agent.state = "paused"
        else if (!running) {
            if (old && old.state !== "finished") notify(agent, t.agentFinished)
            Object.assign(agent, { state: "finished", action: "", cpu: 0, memory: 0, processes: [] })
        } else if (["paused", "preparing"].includes(agent.state)) agent.state = "working"
        agents.set(id, agent)
    }
}

/** Що агент робить, розповідають його ж хуки, див. settings.json */
function readEvents(agent: Tracked) {
    const events = lines(`${stateOf(agent.id)}/events.jsonl`)
    const first = agent.read === 0
    for (const line of events.slice(agent.read)) {
        let event: any
        try {
            event = JSON.parse(line)
        } catch {
            continue
        }
        const before = agent.state
        if (event.event === "Stop") agent.state = "done"
        else if (event.event === "StopFailure") agent.state = "failed"
        else if (event.event === "PermissionRequest") agent.state = "waiting"
        else if (event.event !== "Notification") agent.state = "working"
        else if (event.kind && event.kind !== "idle_prompt" && event.kind !== "auth_success") agent.state = "waiting"

        if (event.event === "PreToolUse" || event.event === "PermissionRequest")
            agent.action = event.about ?? event.command ?? event.tool ?? ""
        else if (event.event.startsWith("Stop")) agent.action = ""

        // Старі події після перезапуску служби лише відновлюють стан
        if (first || before === agent.state) continue
        if (agent.state === "waiting") notify(agent, t.agentWaits)
        if (agent.state === "done") notify(agent, t.agentDone)
        if (agent.state === "failed") notify(agent, t.agentFailed)
    }
    agent.read = events.length
}

function processesOf(group: string) {
    const pids = [...lines(`${group}/cgroup.procs`), ...lines(`${group}/container/cgroup.procs`)]
    return pids.flatMap((pid) => {
        const command = lines(`/proc/${pid}/cmdline`).join(" ").replace(/\0/g, " ").trim()
        const own = /^(\S*\/)?(catatonit|podman-init|claude|jq)\b|^\/run\/podman-init/.test(command)
        return command && !own ? [{ pid: Number(pid), command: command.slice(0, 200) }] : []
    })
}

function measure(agent: Tracked) {
    const { group } = agent
    const now = GLib.get_monotonic_time()
    const usage = field(`${group}/cpu.stat`, "usage_usec")
    if (agent.time) agent.cpu = Math.max(0, (usage - agent.usage) / (now - agent.time))
    agent.usage = usage
    agent.time = now
    agent.memory = Number(lines(`${group}/memory.current`)[0] ?? 0) / GB
    const [quota, period] = (lines(`${group}/cpu.max`)[0] ?? "max 100000").split(" ")
    agent.cpuLimit = quota === "max" ? cores : Number(quota) / Number(period)
    agent.memoryLimit = Number(lines(`${group}/memory.max`)[0]) / GB || memoryCeiling
    agent.processes = processesOf(group)

    const hits = field(`${group}/memory.events`, "oom_kill") + field(`${group}/pids.events`, "max")
    if (hits > agent.hits && agent.time) notify(agent, t.agentLimit)
    agent.hits = hits
}

let object: any
let idle = 0
let last = ""

const publicList = () =>
    JSON.stringify([...agents.values()].map(({ group, usage, time, read, hits, ...agent }) => agent))

function emit() {
    const list = publicList()
    if (list !== last) object.emit_signal("Changed", new GLib.Variant("(s)", [(last = list)]))
}

let reloading: Promise<void> | null = null
const reloadOnce = () => (reloading ??= reload().finally(() => (reloading = null)))

async function tick() {
    let lost = false
    for (const agent of agents.values()) {
        if (!agent.group) continue
        if (!GLib.file_test(agent.group, GLib.FileTest.EXISTS)) lost = true
        else {
            if (agent.state !== "paused") readEvents(agent)
            measure(agent)
        }
    }
    if (lost) await reloadOnce()
    emit()
    idle = agents.size === 0 ? idle + 1 : 0
    if (idle > IDLE_TICKS) loop.quit()
}

/** Назва образу містить відбиток файлів: після оновлення системи він збереться наново */
async function image() {
    const sum = new GLib.Checksum(GLib.ChecksumType.SHA256)
    for (const file of ["Containerfile", "start", "settings.json"]) sum.update(text(`${SOURCE}/${file}`))
    const name = `${IMAGE}:${sum.get_string()!.slice(0, 12)}`
    await podman("image", "exists", name).catch(() => podman("build", "--tag", name, SOURCE))
    return name
}

async function start(project: string, profile: Profile, task: string) {
    const all: any[] = JSON.parse(await execAsync(["project", "list", "--json"]))
    const found = all.find(({ name }) => name === project)
    if (!found) throw Error(`no project ${project}`)
    const token = Secret.password_lookup_sync(schema, attributes, null)
    if (!token) throw Error("login")

    let number = 1
    while (agents.has(`agent-${project}-${number}`)) number++
    const id = `agent-${project}-${number}`
    const limits = profiles[profile] ?? profiles.light
    const cpuLimit = Math.min(limits.cpu, cpuCeiling)
    const memoryLimit = Math.min(limits.memory, memoryCeiling)
    agents.set(id, {
        ...{ id, project, task, cpuLimit, memoryLimit, state: "preparing", action: "", cpu: 0, memory: 0 },
        ...{ started: Math.floor(Date.now() / 1000), processes: [] },
        ...{ group: "", usage: 0, time: 0, read: 0, hits: 0 },
    })
    emit()

    try {
        await execAsync([
            ...["systemctl", "--user", "set-property", "--runtime", "agents.slice"],
            `CPUQuota=${Math.round(cores * 75)}%`,
        ])
        const state = stateOf(id)
        const secret = `${GLib.get_user_runtime_dir()}/agents`
        for (const path of [state, homeOf(project), secret]) GLib.mkdir_with_parents(path, 0o700)
        GLib.file_set_contents(`${state}/events.jsonl`, "")
        GLib.file_set_contents_full(`${secret}/token`, token, GLib.FileSetContentsFlags.CONSISTENT, 0o600)

        await podman(
            ...["run", "--detach", "--interactive", "--tty", "--init", "--name", id],
            ...["--label", `${LABEL}=${project}`, "--label", `${LABEL}.task=${task}`],
            ...["--cgroup-parent", "agents.slice", "--cpus", String(cpuLimit)],
            ...["--memory", `${Math.round(memoryLimit * 1024)}m`, "--memory-swap", `${Math.round(memoryLimit * 1024)}m`],
            // Екран агента не журнал: його показує термінал, а команди пишуть хуки
            ...["--log-driver", "none"],
            ...["--pids-limit", "512", "--oom-score-adj", "500"],
            ...["--cap-drop", "all", "--security-opt", "no-new-privileges", "--userns", "keep-id"],
            ...["--hostname", project, "--workdir", "/work", "--env", "HOME=/home/agent"],
            ...["--env", "TERM=xterm-256color", "--env", "COLORTERM=truecolor"],
            ...["--volume", `${found.path}:/work:z`, "--volume", `${homeOf(project)}:/home/agent:z`],
            ...["--volume", `${state}:/run/agent:z`, "--volume", `${secret}/token:/run/token:ro,z`],
            ...["--volume", "/usr/bin/claude:/usr/local/bin/claude:ro"],
            await image(),
            ...(task ? [task] : []),
        )
        await reload()
    } catch (error) {
        const agent = agents.get(id)!
        agents.delete(id)
        console.error(error)
        notify(agent, t.agentNotStarted)
        throw error
    } finally {
        emit()
    }
    return id
}

function known(id: string) {
    const agent = agents.get(id)
    if (!agent) throw Error(`no agent ${id}`)
    return agent
}

/** Ядро робить це миттєво, а запуск podman під навантаженням триває понад секунду */
function control({ group }: Tracked, file: "cgroup.freeze" | "cgroup.kill", value = "1") {
    try {
        // cgroup.kill відкривається лише на запис
        const stream = Gio.File.new_for_path(`${group}/${file}`).append_to(Gio.FileCreateFlags.NONE, null)
        stream.write_all(new TextEncoder().encode(value), null)
        stream.close(null)
    } catch (error) {
        console.error(error)
    }
}

const methods: Record<string, (...args: any[]) => unknown> = {
    List: publicList,
    Ready: () => Secret.password_lookup_sync(schema, attributes, null) !== null,
    Start: start,
    async Pause(id: string) {
        const agent = known(id)
        control(agent, "cgroup.freeze")
        agent.state = "paused"
        emit()
        await podman("pause", id)
        await reload()
    },
    async Resume(id: string) {
        const agent = known(id)
        await podman("unpause", id)
        control(agent, "cgroup.freeze", "0")
        agent.state = "working"
        // Стан до паузи відновлюють уже прочитані події
        agent.read = 0
        await reload()
    },
    async Stop(id: string) {
        const agent = known(id)
        if (agent.group) control(agent, "cgroup.kill")
        // Прибираємо зі списку одразу, щоб не сповіщати про те, що користувач зробив сам
        agents.delete(id)
        emit()
        await podman("rm", "--force", "--time", "0", id)
        await reload()
    },
    async Limit(id: string, cpu: number, memory: number) {
        known(id)
        const cpus = Math.min(Math.max(cpu, 0.5), cpuCeiling)
        const megabytes = Math.round(Math.min(Math.max(memory, 0.5), memoryCeiling) * 1024)
        const size = ["--memory", `${megabytes}m`, "--memory-swap", `${megabytes}m`]
        await podman("update", "--cpus", String(cpus), ...size, id)
    },
    async Kill(id: string, pid: number) {
        // Лише процес цього агента, а не будь-який у системі
        if (!known(id).processes.some((process) => process.pid === pid)) throw Error(`no process ${pid}`)
        await execAsync(["kill", String(pid)])
    },
    Logs(id: string) {
        known(id)
        return lines(`${stateOf(id)}/events.jsonl`)
            .map((line) => JSON.parse(line))
            .filter((event) => event.event !== "PostToolUse" && event.event !== "Notification")
            .slice(-200)
            .map(({ at, event, tool, command }) =>
                [
                    GLib.DateTime.new_from_unix_local(at).format("%H:%M:%S"),
                    event === "PreToolUse" ? tool : event,
                    command ?? "",
                ].join(" "),
            )
            .join("\n")
    },
}

const loop = GLib.MainLoop.new(null, false)

async function serve() {
    const handlers: Record<string, unknown> = {}
    for (const [name, method] of Object.entries(methods))
        handlers[`${name}Async`] = async (args: unknown[], invocation: Gio.DBusMethodInvocation) => {
            idle = 0
            try {
                const result = await method(...args)
                emit()
                const signature = { string: "(s)", boolean: "(b)" }[typeof result as string]
                invocation.return_value(signature ? new GLib.Variant(signature, [result]) : null)
            } catch (error) {
                invocation.return_dbus_error(`${BUS}.Error`, error instanceof Error ? error.message : String(error))
            }
        }
    object = Gio.DBusExportedObject.wrapJSObject(INTERFACE, handlers)
    await reload().catch(console.error)
    object.export(Gio.DBus.session, PATH)
    Gio.bus_own_name(
        ...([Gio.BusType.SESSION, BUS, Gio.BusNameOwnerFlags.NONE, null, null, () => loop.quit()] as const),
    )
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TICK, () => {
        tick().catch(console.error)
        return GLib.SOURCE_CONTINUE
    })
}

/** Вхід робить користувач: claude setup-token показує токен, ми кладемо його в сховище секретів */
async function login() {
    const inherit = Gio.SubprocessFlags.STDIN_INHERIT
    Gio.Subprocess.new(["claude", "setup-token"], inherit).wait(null)
    print(`\n${t.pasteToken}`)
    Gio.Subprocess.new(["stty", "-echo"], inherit).wait(null)
    const input = new Gio.DataInputStream({ baseStream: GioUnix.InputStream.new(0, false) })
    const token = input.read_line_utf8(null)[0]?.trim()
    Gio.Subprocess.new(["stty", "echo"], inherit).wait(null)
    if (!token?.startsWith("sk-ant-oat")) {
        print(t.wrongToken)
        input.read_line_utf8(null)
        return
    }
    Secret.password_store_sync(schema, attributes, null, t.agents, token, null)
    print(t.tokenSaved)
    input.read_line_utf8(null)
}

const string = { type: "string" }
const tools = [
    {
        name: "list_agents",
        description: "Lists agents: project, state, CPU and memory load, running processes.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        run: () => call("List"),
    },
    {
        name: "read_logs",
        description: "Returns the journal of an agent, or the container output of a project.",
        inputSchema: { type: "object", properties: { name: string }, required: ["name"] },
        annotations: { readOnlyHint: true },
        run: async ({ name }: any) =>
            /^agent-/.test(name)
                ? call("Logs", "(s)", [name])
                : execAsync(["podman", "logs", "--tail", "200", `${name.replace(/[^\w-]/g, "")}_web_1`]),
    },
    {
        name: "pause_agent",
        description: "Pauses an agent without losing its state, or resumes it.",
        inputSchema: {
            type: "object",
            properties: { agent: string, paused: { type: "boolean" } },
            required: ["agent", "paused"],
        },
        run: ({ agent, paused }: any) => call(paused ? "Pause" : "Resume", "(s)", [agent]),
    },
    {
        name: "set_agent_limit",
        description: "Changes CPU cores and memory (GB) of an agent. The user confirms it on screen.",
        inputSchema: {
            type: "object",
            properties: { agent: string, cpu: { type: "number" }, memory: { type: "number" } },
            required: ["agent", "cpu", "memory"],
        },
        ask: ({ agent, cpu, memory }: any) => t.confirmLimit(agent, cpu, memory),
        run: ({ agent, cpu, memory }: any) => call("Limit", "(sdd)", [agent, cpu, memory]),
    },
    {
        name: "start_project",
        description: "Starts the containers of a project. The user confirms it on screen.",
        inputSchema: { type: "object", properties: { project: string }, required: ["project"] },
        ask: ({ project }: any) => t.confirmProject(project),
        run: ({ project }: any) => execAsync(["project", "start", project]),
    },
]

async function confirmed(question: string) {
    const answer = await execAsync([
        ...["notify-send", "--urgency=critical", `--app-name=Claude`, `--action=yes=${t.allow}`, `--action=no=${t.deny}`],
        ...["--", t.confirmation, GLib.markup_escape_text(question, -1)],
    ])
    return answer.trim() === "yes"
}

async function handle(method: string, params: any) {
    if (method === "initialize")
        return {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "system", version: "1.0.0" },
        }
    if (method === "ping") return {}
    if (method === "tools/list") return { tools: tools.map(({ run, ask, ...tool }: any) => tool) }
    if (method !== "tools/call") return null
    const tool: any = tools.find(({ name }) => name === params.name)
    const reply = (text: string, isError = false) => ({ content: [{ type: "text", text }], isError })
    if (!tool) return reply(`unknown tool ${params.name}`, true)
    try {
        const args = params.arguments ?? {}
        if (tool.ask && !(await confirmed(tool.ask(args)))) return reply("The user declined.", true)
        return reply(String((await tool.run(args)) || "ok"))
    } catch (error) {
        return reply(error instanceof Error ? error.message : String(error), true)
    }
}

/** Конектор системи: MCP через стандартний ввід і вивід */
function mcp() {
    const input = new Gio.DataInputStream({ baseStream: GioUnix.InputStream.new(0, false) })
    const output = GioUnix.OutputStream.new(1, false)
    const send = (message: unknown) => output.write_all(new TextEncoder().encode(`${JSON.stringify(message)}\n`), null)

    const next = () =>
        input.read_line_async(GLib.PRIORITY_DEFAULT, null, (_, result) => {
            const line = input.read_line_finish_utf8(result)[0]
            if (line === null) return loop.quit()
            next()
            if (!line.trim()) return
            const { id, method, params } = JSON.parse(line)
            if (id === undefined) return
            handle(method, params).then((value) =>
                send(
                    value
                        ? { jsonrpc: "2.0", id, result: value }
                        : { jsonrpc: "2.0", id, error: { code: -32601, message: `unknown method ${method}` } },
                ),
            )
        })
    next()
}

/** Набір «Система» увімкнений одразу. Якщо користувач його прибере, вдруге не додаємо */
async function register() {
    const saved = read("agents", { registered: false })
    if (saved.registered) return
    await execAsync(["claude", "mcp", "add", "--scope", "user", "system", "--", "/usr/libexec/agents", "mcp"])
    write("agents", { registered: true })
}

const mode = system.programArgs[0]
if (mode === "login") {
    await login()
} else {
    if (mode === "mcp") mcp()
    else if (mode === "register") register().catch(console.error).finally(() => loop.quit())
    else serve()
    await loop.runAsync()
}
