import AstalNetwork from "gi://AstalNetwork?version=0.1"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createBinding, createComputed, createState, For } from "ags"
import { t } from "./i18n"

type AccessPoint = AstalNetwork.AccessPoint

const network = AstalNetwork.get_default()
export const wifi = network.wifi

const [networks, setNetworks] = createState<AccessPoint[]>([])
const [asking, setAsking] = createState("")
const [connecting, setConnecting] = createState("")
const [failure, setFailure] = createState({ ssid: "", text: "" })

/** Збережені підключення до цієї мережі */
const connections = (point: AccessPoint) =>
    wifi.device
        ?.get_access_point_by_path(point.get_path())
        ?.filter_connections(network.client.get_connections()) ?? []

/** Одна мережа має кілька точок доступу, показуємо найсильнішу або ту, що під'єднана */
function update() {
    const best = new Map<string, AccessPoint>()
    const weight = (point: AccessPoint) => point.strength + (point.active ? 1000 : 0)
    for (const point of wifi.accessPoints) {
        const known = point.ssid && best.get(point.ssid)
        if (point.ssid && (!known || weight(point) > weight(known))) best.set(point.ssid, point)
    }
    setNetworks([...best.values()].sort((a, b) => weight(b) - weight(a)))
}

for (const signal of ["notify::access-points", "notify::active-access-point"]) wifi.connect(signal, update)
update()

export function openWifi() {
    setAsking("")
    setFailure({ ssid: "", text: "" })
    if (wifi.device && wifi.enabled) wifi.scan()
}

async function connect(point: AccessPoint, password: string | null = null) {
    const ssid = point.ssid!
    const known = connections(point).length > 0
    setAsking("")
    setFailure({ ssid: "", text: "" })
    setConnecting(ssid)
    try {
        await new Promise<void>((resolve, reject) =>
            point.activate(password, (_, result) => {
                try {
                    point.activate_finish(result)
                    resolve()
                } catch (error) {
                    reject(error)
                }
            }),
        )
    } catch (error) {
        const wrong =
            error instanceof AstalNetwork.ActivationError &&
            error.code === AstalNetwork.ActivationError.AUTH_FAILED
        setFailure({ ssid, text: wrong ? t.wrongPassword : t.connectionFailed })
        if (wrong) setAsking(ssid)
        // Не лишаємо збереженою мережу, до якої жодного разу не вдалося під'єднатися
        if (!known) for (const connection of connections(point)) connection.delete_async(null, null)
        console.error(`wifi: ${error}`)
    } finally {
        setConnecting("")
    }
}

function choose(point: AccessPoint) {
    if (point.active) return
    if (point.requiresPassword && connections(point).length === 0)
        setAsking((ssid) => (ssid === point.ssid ? "" : point.ssid!))
    else connect(point)
}

function Network({ point }: { point: AccessPoint }) {
    const ssid = point.ssid!
    const active = createBinding(point, "active")
    const detail = createComputed(() => {
        if (connecting() === ssid) return t.connecting
        if (failure().ssid === ssid) return failure().text
        if (active()) return t.connected
        return connections(point).length > 0 ? t.saved : ""
    })

    return (
        <box orientation={Gtk.Orientation.VERTICAL}>
            <button class={active((a) => (a ? "row selected" : "row"))} onClicked={() => choose(point)}>
                <box spacing={14}>
                    <image iconName={createBinding(point, "iconName")} pixelSize={18} />
                    <label label={ssid} ellipsize={Pango.EllipsizeMode.END} />
                    <label class="soft" hexpand xalign={1} label={detail} />
                    <image visible={point.requiresPassword} iconName="channel-secure-symbolic" pixelSize={14} />
                </box>
            </button>
            <entry
                class="field"
                visible={asking((name) => name === ssid)}
                onNotifyVisible={(self) => self.visible && self.grab_focus()}
                placeholderText={t.password}
                visibility={false}
                inputPurpose={Gtk.InputPurpose.PASSWORD}
                onActivate={(self) => {
                    const password = self.text
                    self.text = ""
                    if (password) connect(point, password)
                }}
            />
        </box>
    )
}

export function WifiList() {
    return (
        <box orientation={Gtk.Orientation.VERTICAL}>
            <label class="empty" visible={networks((all) => all.length === 0)} label={t.searching} />
            <For each={networks}>{(point) => <Network point={point} />}</For>
        </box>
    )
}
