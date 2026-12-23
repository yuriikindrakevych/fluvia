import app from "ags/gtk4/app"
import Gio from "gi://Gio?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import { createState } from "ags"
import { change, settings, Settings } from "./settings"
import dark from "./theme-dark.css"
import light from "./theme-light.css"
import style from "./style.css"

type Theme = Settings["theme"]

const [theme, setTheme] = createState<Theme>(settings.theme)
export { theme }

export function applyTheme(name: Theme) {
    setTheme(name)
    if (settings.theme !== name) change({ theme: name })
    app.apply_css((name === "light" ? light : dark) + style, true)
    Gtk.Settings.get_default()!.gtkApplicationPreferDarkTheme = name === "dark"
    // Цю настройку читають браузер та інші програми
    Gio.Settings.new("org.gnome.desktop.interface").set_string("color-scheme", `prefer-${name}`)
}
