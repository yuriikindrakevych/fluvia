import GLib from "gi://GLib?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { Accessor, createComputed, For } from "ags"
import { timeout, Timer } from "ags/time"
import * as agents from "./agents"
import { Agent, Profile, profiles } from "./agents-api"
import { number, t } from "./i18n"
import Popup, { close } from "./popup"

const cores = Math.max(1, Math.floor(GLib.get_num_processors() * 0.75))

function memory() {
    const [, bytes] = GLib.file_get_contents("/proc/meminfo")
    return (Number(new TextDecoder().decode(bytes).match(/\d+/)![0]) / 1024 ** 2) * 0.7
}

type LimitProps = {
    used: Accessor<string>
    limit: Accessor<string>
    value: Accessor<number>
    max: number
    onChange: (value: number) => void
}

function Limit({ used, limit, value, max, onChange }: LimitProps) {
    let timer: Timer | null = null

    return (
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
            <box>
                <label label={used} hexpand xalign={0} />
                <label class="strong" label={limit} />
            </box>
            <slider
                min={0.5}
                max={max}
                step={0.5}
                value={value}
                onChangeValue={({ value }) => {
                    // Поки тягнуть повзунок, ліміт не змінюємо
                    timer?.cancel()
                    timer = timeout(400, () => onChange(Math.round(value * 2) / 2))
                }}
            />
        </box>
    )
}

function duration(started: number) {
    const minutes = Math.max(0, Math.floor((Date.now() / 1000 - started) / 60))
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}

function Card({ id }: { id: string }) {
    const first = agents.agents.peek().find((agent) => agent.id === id)!
    let known = first
    // Картка живе ще мить після того, як агент зник зі списку
    const agent = agents.agents((all) => (known = all.find((agent) => agent.id === id) ?? known))
    const active = agent(({ state }) => state !== "finished" && state !== "preparing")
    const paused = agent(({ state }) => state === "paused")

    return (
        <box class="agent" orientation={Gtk.Orientation.VERTICAL} spacing={10}>
            <box spacing={24}>
                <box orientation={Gtk.Orientation.VERTICAL} valign={Gtk.Align.CENTER} widthRequest={190} spacing={6}>
                    <button
                        class="name"
                        halign={Gtk.Align.START}
                        tooltipText={t.openAgent}
                        sensitive={active}
                        onClicked={() => {
                            close()
                            agents.open(agent.peek())
                        }}
                    >
                        <label label={first.project} ellipsize={Pango.EllipsizeMode.END} maxWidthChars={14} />
                    </button>
                    <label
                        class={agent(({ state }) => `state ${state}`)}
                        halign={Gtk.Align.START}
                        label={agent(({ state, action }) => (state === "working" && action) || t.agentState[state])}
                        ellipsize={Pango.EllipsizeMode.END}
                        maxWidthChars={22}
                    />
                    <label class="soft small" xalign={0} label={agent(({ started }) => duration(started))} />
                </box>
                <box orientation={Gtk.Orientation.VERTICAL} hexpand spacing={6} sensitive={active}>
                    <Limit
                        used={agent(({ cpu }) => t.cpuUsed(number(cpu)))}
                        limit={agent(({ cpuLimit }) => t.cpuLimit(number(cpuLimit)))}
                        value={agent(({ cpuLimit }) => cpuLimit)}
                        max={cores}
                        onChange={(value) => agents.limit(agent.peek(), value, agent.peek().memoryLimit)}
                    />
                    <Limit
                        used={agent(({ memory }) => t.memoryUsed(number(memory)))}
                        limit={agent(({ memoryLimit }) => t.memoryLimit(number(memoryLimit)))}
                        value={agent(({ memoryLimit }) => memoryLimit)}
                        max={memory()}
                        onChange={(value) => agents.limit(agent.peek(), agent.peek().cpuLimit, value)}
                    />
                </box>
                <box orientation={Gtk.Orientation.VERTICAL} valign={Gtk.Align.CENTER} spacing={10} widthRequest={130}>
                    <button
                        class="pill-button primary"
                        sensitive={active}
                        onClicked={() => (paused.peek() ? agents.resume : agents.pause)(agent.peek())}
                    >
                        <label label={paused((value) => (value ? t.resume : t.pause))} />
                    </button>
                    <button class="pill-button" onClicked={() => agents.stop(agent.peek())}>
                        <label label={agent(({ state }) => (state === "finished" ? t.remove : t.stop))} />
                    </button>
                </box>
            </box>
            <box orientation={Gtk.Orientation.VERTICAL} visible={agent(({ processes }) => processes.length > 0)}>
                <For each={agent(({ processes }) => processes.slice(0, 3))} id={(process) => process.pid}>
                    {(process) => (
                        <box spacing={10}>
                            <label
                                class="soft small mono"
                                hexpand
                                xalign={0}
                                label={process.command}
                                ellipsize={Pango.EllipsizeMode.END}
                            />
                            <button
                                class="round"
                                tooltipText={t.endProcess}
                                onClicked={() => agents.kill(agent.peek(), process.pid)}
                            >
                                <image iconName="window-close-symbolic" pixelSize={14} />
                            </button>
                        </box>
                    )}
                </For>
            </box>
        </box>
    )
}

export default function AgentsPanel() {
    const ids = agents.agents((all) => all.map((agent) => agent.id))
    const used = agents.agents((all) => all.reduce((sum, agent) => sum + agent.cpu, 0))

    return (
        <Popup name="agents" halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER}>
            <box class="card agents" orientation={Gtk.Orientation.VERTICAL} spacing={16} widthRequest={860}>
                <box spacing={12}>
                    <label
                        class="heading"
                        hexpand
                        xalign={0}
                        label={used((value) => t.agentsLoad(number(value), String(cores)))}
                    />
                    {(Object.keys(profiles) as Profile[]).map((profile) => (
                        <button
                            class={agents.profile((current) =>
                                current === profile ? "pill-button primary" : "pill-button",
                            )}
                            onClicked={() => agents.chooseProfile(profile)}
                        >
                            <label label={t.profile[profile]} />
                        </button>
                    ))}
                </box>
                <label class="empty" visible={ids((all) => all.length === 0)} label={t.noAgents} wrap />
                <scrolledwindow
                    visible={ids((all) => all.length > 0)}
                    hscrollbarPolicy={Gtk.PolicyType.NEVER}
                    propagateNaturalHeight
                    maxContentHeight={520}
                >
                    <box orientation={Gtk.Orientation.VERTICAL} spacing={16}>
                        <For each={ids}>{(id) => <Card id={id} />}</For>
                    </box>
                </scrolledwindow>
            </box>
        </Popup>
    )
}
