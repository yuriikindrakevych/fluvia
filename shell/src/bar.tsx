import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import AstalBattery from "gi://AstalBattery?version=0.1"
import AstalNetwork from "gi://AstalNetwork?version=0.1"
import AstalWp from "gi://AstalWp?version=0.1"
import Gdk from "gi://Gdk?version=4.0"
import GLib from "gi://GLib?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createBinding, createComputed, For, onCleanup } from "ags"
import { createPoll } from "ags/time"
import { accounts, current } from "./accounts"
import { agents } from "./agents"
import { formatDate, number, t } from "./i18n"
import * as niri from "./niri"
import { toggle } from "./popup"
import Taskbar from "./taskbar"

function Workspaces({ output }: { output: string }) {
    const own = niri.workspaces((all) => all.filter((w) => w.output === output))

    return (
        <box class="workspaces">
            <For each={own}>
                {(w) => (
                    <button
                        class={[
                            w.is_active ? "active" : "",
                            w.is_urgent ? "urgent" : "",
                        ].join(" ")}
                        tooltipText={`${t.workspace} ${w.name ?? w.idx}`}
                        onClicked={() => niri.focusWorkspace(w.id)}
                    >
                        <label label={w.name ?? String(w.idx)} />
                    </button>
                )}
            </For>
        </box>
    )
}

function Layout() {
    return (
        <button
            visible={niri.layouts((l) => l.names.length > 1)}
            tooltipText={t.layout}
            onClicked={() => niri.nextLayout()}
        >
            <label label={niri.layoutName} />
        </button>
    )
}

function Network() {
    const network = AstalNetwork.get_default()
    const primary = createBinding(network, "primary")
    const wifiIcon = createBinding(network.wifi, "iconName")
    const ssid = createBinding(network.wifi, "ssid")
    const { WIFI, WIRED } = AstalNetwork.Primary

    const icon = createComputed(() => {
        if (primary() === WIFI) return wifiIcon()
        return primary() === WIRED ? "network-wired-symbolic" : "network-offline-symbolic"
    })
    const text = createComputed(() => {
        if (primary() === WIFI) return ssid() ?? t.network
        return primary() === WIRED ? t.wired : t.offline
    })

    return <image iconName={icon} tooltipText={text} />
}

function Sound() {
    const speaker = AstalWp.get_default()!.defaultSpeaker
    const volume = createBinding(speaker, "volume")
    const mute = createBinding(speaker, "mute")

    return (
        <image
            iconName={createBinding(speaker, "volumeIcon")}
            tooltipText={createComputed(() =>
                mute() ? t.muted : `${t.sound}: ${Math.round(volume() * 100)}%`,
            )}
        />
    )
}

function Battery() {
    const battery = AstalBattery.get_default()

    return (
        <box visible={createBinding(battery, "isPresent")} tooltipText={t.battery} spacing={6}>
            <image iconName={createBinding(battery, "batteryIconName")} />
            <label label={createBinding(battery, "percentage")((p) => `${Math.round(p * 100)}%`)} />
        </box>
    )
}

function Account() {
    const name = createComputed(() => accounts().find((a) => a.id === current())?.name ?? "")

    return (
        <button
            class="account"
            visible={accounts((all) => all.length > 1)}
            tooltipText={t.accounts}
            onClicked={() => toggle("accounts")}
        >
            <label label={name} ellipsize={Pango.EllipsizeMode.END} maxWidthChars={16} />
        </button>
    )
}

/** Скільки агентів працює і скільки ядер вони разом займають */
function Agents() {
    const waits = agents((all) => all.some(({ state }) => state === "waiting"))

    return (
        <button
            class={waits((value) => (value ? "agents-indicator waiting" : "agents-indicator"))}
            visible={agents((all) => all.length > 0)}
            tooltipText={t.agents}
            onClicked={() => toggle("agents")}
        >
            <box spacing={6}>
                <image iconName="system-run-symbolic" />
                <label
                    label={agents((all) => {
                        const active = all.filter(({ state }) => state === "working" || state === "waiting")
                        const load = all.reduce((sum, { cpu }) => sum + cpu, 0)
                        return `${active.length} · ${number(load)}`
                    })}
                />
            </box>
        </button>
    )
}

function Clock() {
    const now = () => GLib.DateTime.new_now_local().format("%H:%M")!
    const time = createPoll(now(), 1000, now)

    return <label class="clock" label={time} tooltipText={time(() => formatDate(new Date()))} />
}

export default function Bar({ monitor }: { monitor: Gdk.Monitor }) {
    const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
    let window: Astal.Window

    onCleanup(() => window.destroy())

    return (
        <window
            $={(self) => (window = self)}
            visible
            name={`bar-${monitor.connector}`}
            namespace="bar"
            class="bar"
            gdkmonitor={monitor}
            exclusivity={Astal.Exclusivity.EXCLUSIVE}
            anchor={TOP | LEFT | RIGHT}
            application={app}
        >
            <centerbox>
                <box $type="start" class="pill">
                    <Workspaces output={monitor.connector!} />
                    <Account />
                    <Taskbar output={monitor.connector!} />
                    <label
                        class="title"
                        visible={niri.title(Boolean)}
                        label={niri.title}
                        ellipsize={Pango.EllipsizeMode.END}
                        maxWidthChars={48}
                    />
                </box>
                <box $type="end" class="pill status" valign={Gtk.Align.CENTER}>
                    <Agents />
                    <Layout />
                    <button tooltipText={t.quick} onClicked={() => toggle("quick")}>
                        <box spacing={18}>
                            <Network />
                            <Sound />
                            <Battery />
                            <Clock />
                        </box>
                    </button>
                </box>
            </centerbox>
        </window>
    )
}
