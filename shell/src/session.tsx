import Gtk from "gi://Gtk?version=4.0"
import { execAsync } from "ags/process"
import { t } from "./i18n"
import * as niri from "./niri"
import Popup, { close } from "./popup"

const systemctl =
    (...command: string[]) =>
    () =>
        execAsync(["systemctl", ...command]).catch(console.error)

export const lock = systemctl("--user", "start", "fluvia-lock.service")

const actions = [
    { label: t.lock, icon: "system-lock-screen-symbolic", run: lock },
    // Екран блокує служба простою ще до засинання
    { label: t.sleep, icon: "weather-clear-night-symbolic", run: systemctl("suspend") },
    { label: t.logout, icon: "system-log-out-symbolic", run: niri.quit },
    { label: t.reboot, icon: "system-reboot-symbolic", run: systemctl("reboot") },
    { label: t.poweroff, icon: "system-shutdown-symbolic", run: systemctl("poweroff") },
]

export default function Session() {
    let first: Gtk.Button | undefined

    return (
        <Popup
            name="session"
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            onShow={() => first?.grab_focus()}
        >
            <box class="card session">
                {actions.map(({ label, icon, run }) => (
                    <button
                        $={(self) => (first ??= self)}
                        onClicked={() => {
                            close()
                            run()
                        }}
                    >
                        <box orientation={Gtk.Orientation.VERTICAL} spacing={12}>
                            <image iconName={icon} pixelSize={30} />
                            <label label={label} />
                        </box>
                    </button>
                ))}
            </box>
        </Popup>
    )
}
