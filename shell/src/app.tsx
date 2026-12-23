import app from "ags/gtk4/app"
import { createBinding, For, This } from "ags"
import AccountSwitcher from "./account-switcher"
import { openBrowser } from "./accounts"
import Bar from "./bar"
import Launcher from "./launcher"
import * as niri from "./niri"
import NotificationPopups from "./notifications"
import { PopupName, toggle } from "./popup"
import QuickSettings from "./quick-settings"
import Session, { lock } from "./session"
import { settings } from "./settings"
import { onSuperTap } from "./super-tap"
import { applyTheme } from "./theme"
import Wallpaper from "./wallpaper"

const popups: PopupName[] = ["launcher", "quick", "session", "accounts"]

/** Команди від клавіш niri, див. /usr/libexec/shell-request */
function request([command, argument]: string[], respond: (answer: string) => void) {
    if (popups.includes(command as PopupName)) toggle(command as PopupName)
    else if (command === "browser") openBrowser(argument)
    else if (command === "lock") lock()
    else return respond(`unknown command: ${command}`)
    respond("")
}

app.start({
    instanceName: "shell",
    gtkTheme: "Adwaita",
    iconTheme: "Adwaita",
    requestHandler: request,
    main() {
        applyTheme(settings.theme)
        niri.start()
        onSuperTap(() => toggle("launcher"))

        for (const part of [Launcher, QuickSettings, Session, AccountSwitcher, NotificationPopups]) {
            // Збій однієї частини не має лишати користувача без панелі й решти вікон
            try {
                part()
            } catch (error) {
                console.error(error)
            }
        }

        return (
            <For each={createBinding(app, "monitors")}>
                {(monitor) => (
                    <This this={app}>
                        <Wallpaper monitor={monitor} />
                        <Bar monitor={monitor} />
                    </This>
                )}
            </For>
        )
    },
})
