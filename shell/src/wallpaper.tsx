import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import Gio from "gi://Gio?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import { onCleanup } from "ags"
import { theme } from "./theme"

const FOLDER = "/usr/share/backgrounds/ribbons"

export default function Wallpaper({ monitor }: { monitor: Gdk.Monitor }) {
    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor
    let window: Astal.Window

    onCleanup(() => window.destroy())

    return (
        <window
            $={(self) => (window = self)}
            visible
            name={`wallpaper-${monitor.connector}`}
            namespace="wallpaper"
            gdkmonitor={monitor}
            layer={Astal.Layer.BACKGROUND}
            exclusivity={Astal.Exclusivity.IGNORE}
            anchor={TOP | BOTTOM | LEFT | RIGHT}
            application={app}
        >
            <Gtk.Picture
                contentFit={Gtk.ContentFit.COVER}
                file={theme((name) => Gio.File.new_for_path(`${FOLDER}/${name}.png`))}
            />
        </window>
    )
}
