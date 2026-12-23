import AstalWp from "gi://AstalWp?version=0.1"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { Accessor, createBinding, createComputed, createState, For } from "ags"
import { execAsync } from "ags/process"
import { timeout } from "ags/time"
import { bluetooth, BluetoothList, discover } from "./bluetooth"
import { t } from "./i18n"
import * as niri from "./niri"
import { clear, log, Notification, notifd } from "./notifications"
import Popup, { close, toggle } from "./popup"
import { lock } from "./session"
import { change, settings } from "./settings"
import { applyTheme, theme } from "./theme"
import { state, update } from "./update"
import { openWifi, wifi, WifiList } from "./wifi"

type Page = "main" | "wifi" | "bluetooth"

const [page, setPage] = createState<Page>("main")

function show(next: Page) {
    setPage(next)
    if (next === "wifi") openWifi()
    discover(next === "bluetooth")
}

type TileProps = {
    icon: string | Accessor<string>
    label: string
    detail: string | Accessor<string>
    active?: boolean | Accessor<boolean>
    sensitive?: boolean | Accessor<boolean>
    onClicked: () => void
    page?: Page
}

function Tile({ icon, label, detail, active = false, sensitive = true, onClicked, page }: TileProps) {
    const style = (on: boolean) => (on ? "tile active" : "tile")

    return (
        <box class={active instanceof Accessor ? active(style) : style(active)} sensitive={sensitive}>
            <button hexpand onClicked={onClicked}>
                <box spacing={12}>
                    <image iconName={icon} pixelSize={18} />
                    <box hexpand orientation={Gtk.Orientation.VERTICAL} valign={Gtk.Align.CENTER}>
                        <label class="strong" xalign={0} label={label} />
                        <label
                            class="soft small"
                            xalign={0}
                            label={detail}
                            ellipsize={Pango.EllipsizeMode.END}
                            maxWidthChars={14}
                        />
                    </box>
                </box>
            </button>
            {page && (
                <button class="more" tooltipText={label} onClicked={() => show(page)}>
                    <image iconName="go-next-symbolic" />
                </button>
            )}
        </box>
    )
}

function WifiTile() {
    const device = createBinding(wifi, "device")
    const enabled = createBinding(wifi, "enabled")
    const ssid = createBinding(wifi, "ssid")

    return (
        <Tile
            icon={createBinding(wifi, "iconName")}
            label={t.wifi}
            detail={createComputed(() => {
                if (!device()) return t.noWifi
                return enabled() ? ssid() || t.on : t.off
            })}
            active={createComputed(() => Boolean(device()) && enabled())}
            sensitive={device(Boolean)}
            onClicked={() => (wifi.enabled = !wifi.enabled)}
            page="wifi"
        />
    )
}

function BluetoothTile() {
    const powered = createBinding(bluetooth, "isPowered")
    const adapter = createBinding(bluetooth, "adapter")
    const devices = createBinding(bluetooth, "devices")
    const connected = createBinding(bluetooth, "isConnected")

    return (
        <Tile
            icon={powered((on) => `bluetooth-${on ? "active" : "disabled"}-symbolic`)}
            label={t.bluetooth}
            detail={createComputed(() => {
                if (!adapter()) return t.noBluetooth
                if (connected()) return devices().find((d) => d.connected)?.alias ?? t.on
                return powered() ? t.on : t.off
            })}
            active={powered}
            sensitive={adapter(Boolean)}
            onClicked={() => bluetooth.toggle()}
            page="bluetooth"
        />
    )
}

function Tiles() {
    const dnd = createBinding(notifd, "dontDisturb")
    const layout = niri.layouts((l) => l.names[l.current_idx] ?? "")

    return (
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10}>
            <box homogeneous spacing={10}>
                <WifiTile />
                <BluetoothTile />
            </box>
            <box homogeneous spacing={10}>
                <Tile
                    icon="notifications-disabled-symbolic"
                    label={t.dnd}
                    detail={dnd((on) => (on ? t.on : t.off))}
                    active={dnd}
                    onClicked={() => (notifd.dontDisturb = !notifd.dontDisturb)}
                />
                <Tile
                    icon="input-keyboard-symbolic"
                    label={t.layout}
                    detail={layout}
                    onClicked={() => niri.nextLayout()}
                />
            </box>
            <box homogeneous spacing={10}>
                <Tile
                    icon={theme((name) => (name === "dark" ? "night-light-symbolic" : "weather-clear-symbolic"))}
                    label={t.theme}
                    detail={theme((name) => t[name])}
                    onClicked={() => applyTheme(theme.peek() === "dark" ? "light" : "dark")}
                />
                <Tile
                    icon="preferences-desktop-locale-symbolic"
                    label={t.language}
                    detail={t.languageName}
                    onClicked={() => {
                        change({ language: settings.language === "uk" ? "en" : "uk" })
                        // Тексти створюються один раз, тому оболонка перезапускається. Програми це не чіпає
                        execAsync(["systemctl", "--user", "restart", "fluvia-shell.service"]).catch(console.error)
                    }}
                />
            </box>
            <Tile
                icon={state((s) =>
                    s === "ready" ? "system-reboot-symbolic" : "software-update-available-symbolic",
                )}
                label={t.update}
                detail={state((s) => t[s])}
                active={state((s) => s === "running" || s === "ready")}
                // Меню сеансу питає ще раз, щоб не перезавантажити випадково
                onClicked={() => (state.peek() === "ready" ? toggle("session") : update())}
            />
        </box>
    )
}

function Sound() {
    const speaker = AstalWp.get_default()!.defaultSpeaker

    return (
        <box class="slider" spacing={8}>
            <button class="round" tooltipText={t.sound} onClicked={() => speaker.set_mute(!speaker.mute)}>
                <image iconName={createBinding(speaker, "volumeIcon")} pixelSize={18} />
            </button>
            <slider
                hexpand
                tooltipText={t.sound}
                value={createBinding(speaker, "volume")}
                onChangeValue={({ value }) => speaker.set_volume(value)}
            />
        </box>
    )
}

const [brightness, setBrightness] = createState<number | null>(null)

const brightnessctl = (...args: string[]) =>
    execAsync(["brightnessctl", "--class=backlight", "--machine-readable", ...args])

// Відповідь: пристрій,клас,поточне,відсотки,найбільше
const readBrightness = () =>
    brightnessctl("info")
        .then((line) => setBrightness(parseInt(line.split(",")[3]) / 100))
        .catch(() => setBrightness(null))

let pending: number | null = null

function changeBrightness(value: number) {
    const scheduled = pending !== null
    pending = value
    if (scheduled) return
    // Повзунок сипле подіями, команду запускаємо не частіше ніж раз на 50 мс
    timeout(50, () => {
        // Нуль на деяких екранах вимикає підсвітку зовсім
        brightnessctl("set", `${Math.max(1, Math.round(pending! * 100))}%`).catch(console.error)
        pending = null
    })
}

function Brightness() {
    return (
        <box class="slider" spacing={8} visible={brightness((value) => value !== null)}>
            <box class="round">
                <image iconName="display-brightness-symbolic" pixelSize={18} />
            </box>
            <slider
                hexpand
                tooltipText={t.brightness}
                value={brightness((value) => value ?? 0)}
                onChangeValue={({ value }) => changeBrightness(value)}
            />
        </box>
    )
}

function Notifications() {
    return (
        <box orientation={Gtk.Orientation.VERTICAL}>
            <box class="heading">
                <label
                    class="strong"
                    hexpand
                    xalign={0}
                    label={log((all) => (all.length > 0 ? t.notifications : t.noNotifications))}
                />
                <button class="pill-button" visible={log((all) => all.length > 0)} onClicked={clear}>
                    <label label={t.clear} />
                </button>
            </box>
            <scrolledwindow
                visible={log((all) => all.length > 0)}
                hscrollbarPolicy={Gtk.PolicyType.NEVER}
                propagateNaturalHeight
                maxContentHeight={220}
            >
                <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                    <For each={log}>
                        {(notification) => (
                            <box class="inset" orientation={Gtk.Orientation.VERTICAL}>
                                <Notification notification={notification} />
                            </box>
                        )}
                    </For>
                </box>
            </scrolledwindow>
        </box>
    )
}

function ListPage({ name, title, children }: { name: Page; title: string; children: JSX.Element }) {
    return (
        <box $type="named" name={name} orientation={Gtk.Orientation.VERTICAL}>
            <box class="heading" spacing={8}>
                <button class="round" tooltipText={t.back} onClicked={() => show("main")}>
                    <image iconName="go-previous-symbolic" />
                </button>
                <label class="strong" label={title} />
            </box>
            <scrolledwindow
                hscrollbarPolicy={Gtk.PolicyType.NEVER}
                propagateNaturalHeight
                minContentHeight={200}
                maxContentHeight={460}
            >
                {children}
            </scrolledwindow>
        </box>
    )
}

export default function QuickSettings() {
    return (
        <Popup
            name="quick"
            halign={Gtk.Align.END}
            valign={Gtk.Align.START}
            onShow={readBrightness}
            onHide={() => show("main")}
        >
            <box class="card quick" widthRequest={400}>
                <stack
                    $={(self) => page.subscribe(() => (self.visibleChildName = page.peek()))}
                    hexpand
                    vhomogeneous={false}
                >
                    <box $type="named" name="main" orientation={Gtk.Orientation.VERTICAL} spacing={14}>
                        <Tiles />
                        <Sound />
                        <Brightness />
                        <Notifications />
                        <box spacing={10} halign={Gtk.Align.END}>
                            <button
                                class="pill-button"
                                onClicked={() => {
                                    close()
                                    lock()
                                }}
                            >
                                <label label={t.lock} />
                            </button>
                            <button class="pill-button" onClicked={() => toggle("session")}>
                                <label label={t.poweroff} />
                            </button>
                        </box>
                    </box>
                    <ListPage name="wifi" title={t.wifi}>
                        <WifiList />
                    </ListPage>
                    <ListPage name="bluetooth" title={t.bluetooth}>
                        <BluetoothList />
                    </ListPage>
                </stack>
            </box>
        </Popup>
    )
}
