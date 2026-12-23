import AstalBluetooth from "gi://AstalBluetooth?version=0.1"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createBinding, createComputed, createState, For } from "ags"
import { execAsync } from "ags/process"
import { t } from "./i18n"

type Device = AstalBluetooth.Device

export const bluetooth = AstalBluetooth.get_default()

const [pairing, setPairing] = createState("")
const [failed, setFailed] = createState("")

const named = createBinding(bluetooth, "devices")((devices) =>
    devices
        .filter((device) => device.name)
        .sort((a, b) => Number(b.paired) - Number(a.paired) || a.alias.localeCompare(b.alias)),
)

export function discover(enabled: boolean) {
    const adapter = bluetooth.adapter
    if (!adapter?.powered || adapter.discovering === enabled) return
    try {
        if (enabled) adapter.start_discovery()
        else adapter.stop_discovery()
    } catch (error) {
        console.error(`bluetooth: ${error}`)
    }
}

async function toggle(device: Device) {
    setFailed("")
    setPairing(device.address)
    try {
        if (device.connected) await execAsync(["bluetoothctl", "disconnect", device.address])
        else {
            // bluetoothctl сам реєструє агента сполучення, без нього bluez відхиляє частину пристроїв
            if (!device.paired)
                await execAsync([
                    "bluetoothctl",
                    "--agent=NoInputNoOutput",
                    "--timeout=30",
                    "pair",
                    device.address,
                ])
            device.trusted = true
            await execAsync(["bluetoothctl", "--timeout=20", "connect", device.address])
        }
    } catch (error) {
        console.error(`bluetooth: ${error}`)
        setFailed(device.address)
    } finally {
        setPairing("")
    }
}

function DeviceRow({ device }: { device: Device }) {
    const connected = createBinding(device, "connected")
    const battery = createBinding(device, "batteryPercentage")
    const detail = createComputed(() => {
        if (pairing() === device.address) return t.connecting
        if (failed() === device.address) return t.connectionFailed
        if (!connected()) return device.paired ? t.saved : ""
        return battery() > 0 ? `${Math.round(battery() * 100)}%` : t.connected
    })

    return (
        <button class={connected((c) => (c ? "row selected" : "row"))} onClicked={() => toggle(device)}>
            <box spacing={14}>
                <image iconName={`${device.icon || "bluetooth-active"}-symbolic`} pixelSize={18} />
                <label label={device.alias} ellipsize={Pango.EllipsizeMode.END} />
                <label class="soft" hexpand xalign={1} label={detail} />
            </box>
        </button>
    )
}

export function BluetoothList() {
    return (
        <box orientation={Gtk.Orientation.VERTICAL}>
            <label class="empty" visible={named((all) => all.length === 0)} label={t.searching} />
            <For each={named}>{(device) => <DeviceRow device={device} />}</For>
        </box>
    )
}
