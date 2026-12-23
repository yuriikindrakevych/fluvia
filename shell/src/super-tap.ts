import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"
import { execAsync } from "ags/process"

const SOCKET = "/run/super-tap/socket"

async function listen(callback: () => void) {
    const connection = new Gio.SocketClient().connect(Gio.UnixSocketAddress.new(SOCKET), null)
    const read = () =>
        new Promise<number>((resolve, reject) =>
            connection.inputStream.read_bytes_async(16, GLib.PRIORITY_DEFAULT, null, (stream, result) => {
                try {
                    resolve(stream!.read_bytes_finish(result).get_size())
                } catch (error) {
                    reject(error)
                }
            }),
        )

    try {
        while ((await read()) > 0) {
            // Служба не знає про екран блокування, а відкривати щось під ним не треба
            const locked = await execAsync([
                "bash",
                "-c",
                "systemctl --user -q is-active fluvia-lock || pidof -q swaylock",
            ]).then(
                () => true,
                () => false,
            )
            if (!locked) callback()
        }
    } finally {
        connection.close(null)
    }
}

/** Коротке натискання самої клавіші Super. niri 26.04 відпускання клавіш не розпізнає */
export function onSuperTap(callback: () => void) {
    listen(callback)
        .catch((error) => console.error(`super-tap: ${error}`))
        .finally(() =>
            GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
                onSuperTap(callback)
                return GLib.SOURCE_REMOVE
            }),
        )
}
