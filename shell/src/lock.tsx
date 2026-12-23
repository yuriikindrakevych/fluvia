import app from "ags/gtk4/app"
import AstalAuth from "gi://AstalAuth?version=0.1"
import Gdk from "gi://Gdk?version=4.0"
import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import SessionLock from "gi://Gtk4SessionLock?version=1.0"
import { createBinding, createComputed, createRoot, createState } from "ags"
import { execAsync } from "ags/process"
import { createPoll } from "ags/time"
import { formatDate, t } from "./i18n"
import * as niri from "./niri"
import { settings } from "./settings"
import { applyTheme } from "./theme"

/** Екран блокування. Окремий процес: збій панелі не має його зачепити, і навпаки */
const session = SessionLock.Instance.new()

const [status, setStatus] = createState<"" | "checking" | "wrong">("")

function check(entry: Gtk.PasswordEntry) {
    const password = entry.text
    if (!password || status.peek() === "checking") return
    setStatus("checking")
    AstalAuth.Pam.authenticate(password, (_, result) => {
        try {
            AstalAuth.Pam.authenticate_finish(result)
            session.unlock()
        } catch {
            setStatus("wrong")
            entry.text = ""
            entry.grab_focus()
        }
    })
}

function Screen() {
    const now = () => GLib.DateTime.new_now_local().format("%H:%M")!
    const time = createPoll(now(), 1000, now)
    const keyboard = Gdk.Display.get_default()!.get_default_seat()!.get_keyboard()!
    const capsLock = createBinding(keyboard, "capsLockState")
    const hint = createComputed(() => {
        if (status() === "checking") return t.checking
        if (capsLock()) return t.capsLock
        return status() === "wrong" ? t.tryAgain : t.unlockHint
    })
    let entry: Gtk.PasswordEntry

    return (
        <Gtk.Window class="lock popup" onMap={() => entry.grab_focus()}>
            <overlay>
                <Gtk.Picture
                    contentFit={Gtk.ContentFit.COVER}
                    file={Gio.File.new_for_path(`/usr/share/backgrounds/ribbons/${settings.theme}.png`)}
                />
                <box
                    $type="overlay"
                    class="card"
                    orientation={Gtk.Orientation.VERTICAL}
                    halign={Gtk.Align.CENTER}
                    valign={Gtk.Align.CENTER}
                    widthRequest={420}
                >
                    <label class="time" label={time} />
                    <label class="soft" label={time(() => formatDate(new Date()))} />
                    <box class="unlock" spacing={4}>
                        <Gtk.PasswordEntry
                            $={(self) => (entry = self)}
                            hexpand
                            showPeekIcon
                            placeholderText={t.enterPassword}
                            sensitive={status((s) => s !== "checking")}
                            onActivate={check}
                            onNotifyText={({ text }) => text && setStatus("")}
                        >
                            <Gtk.EventControllerKey
                                propagationPhase={Gtk.PropagationPhase.CAPTURE}
                                onKeyPressed={(_, key) => {
                                    if (key !== Gdk.KEY_Escape) return false
                                    entry.text = ""
                                    return true
                                }}
                            />
                        </Gtk.PasswordEntry>
                        <button
                            class="round"
                            valign={Gtk.Align.CENTER}
                            focusOnClick={false}
                            visible={niri.layouts((l) => l.names.length > 1)}
                            onClicked={() => niri.nextLayout()}
                        >
                            <label label={niri.layoutName} />
                        </button>
                        <button
                            class="round go"
                            valign={Gtk.Align.CENTER}
                            focusOnClick={false}
                            onClicked={() => check(entry)}
                        >
                            <image iconName="go-next-symbolic" />
                        </button>
                    </box>
                    <label
                        class={status((s) => `hint ${s}`)}
                        label={hint}
                        wrap
                        justify={Gtk.Justification.CENTER}
                    />
                </box>
            </overlay>
        </Gtk.Window>
    ) as Gtk.Window
}

app.start({
    instanceName: "lock",
    gtkTheme: "Adwaita",
    iconTheme: "Adwaita",
    main() {
        try {
            applyTheme(settings.theme)
            niri.start()
            session.connect("monitor", (_, monitor) =>
                session.assign_window_to_monitor(createRoot(Screen), monitor),
            )
            // Ноутбук засинає лише після цього повідомлення
            session.connect("locked", () => execAsync(["systemd-notify", "--ready"]).catch(console.error))
            session.connect("failed", () => app.quit(1))
            // Бібліотека шле unlocked ще до самого розблокування. Вийти відразу означало б
            // лишити сеанс замкненим без поля для пароля
            session.connect("unlocked", () =>
                GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    app.quit(0)
                    return GLib.SOURCE_REMOVE
                }),
            )
            session.lock()
        } catch (error) {
            // Код помилки каже systemd запустити екран знову, а потім запасний
            console.error(error)
            app.quit(1)
        }
    },
})
