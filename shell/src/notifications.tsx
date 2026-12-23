import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import AstalNotifd from "gi://AstalNotifd?version=0.1"
import GLib from "gi://GLib?version=2.0"
import Gtk from "gi://Gtk?version=4.0"
import Pango from "gi://Pango?version=1.0"
import { createComputed, createState, For } from "ags"
import { timeout } from "ags/time"
import { t } from "./i18n"
import { opened } from "./popup"

const POPUP_TIME = 6000
const LOG_LIMIT = 50

type Notification = AstalNotifd.Notification

export const notifd = AstalNotifd.get_default()
// Сповіщення лишається в журналі, доки його не закриє користувач або сама програма
notifd.ignoreTimeout = true

const [popups, setPopups] = createState<Notification[]>([])
const [log, setLog] = createState<Notification[]>([])
export { log }

const updateLog = () =>
    setLog([...notifd.notifications].sort((a, b) => b.time - a.time || b.id - a.id))

const hidePopup = (id: number) => setPopups((all) => all.filter((n) => n.id !== id))

notifd.connect("notified", (_, id) => {
    const notification = notifd.get_notification(id)
    if (!notification) return
    updateLog()
    for (const old of log.peek().slice(LOG_LIMIT)) old.dismiss()

    const critical = notification.urgency === AstalNotifd.Urgency.CRITICAL
    if (notifd.dontDisturb && !critical) return
    setPopups((all) => [notification, ...all.filter((n) => n.id !== id)].slice(0, 4))
    if (critical) return
    timeout(POPUP_TIME, () => {
        // За цей час програма могла оновити те саме сповіщення
        if (!popups.peek().includes(notification)) return
        hidePopup(id)
        if (notification.transient) notification.expire()
    })
})

notifd.connect("resolved", (_, id) => {
    hidePopup(id)
    updateLog()
})

updateLog()

export const clear = () => log.peek().forEach((notification) => notification.dismiss())

function markup(text: string) {
    try {
        Pango.parse_markup(text, -1, "\0")
        return text
    } catch {
        return GLib.markup_escape_text(text, -1)
    }
}

export function Notification({ notification: n }: { notification: Notification }) {
    const actions = n.actions.filter((action) => action.id !== "default")
    const invoke = (id: string) => {
        n.invoke(id)
        if (!n.resident) n.dismiss()
    }

    return (
        <box class="notification" orientation={Gtk.Orientation.VERTICAL} spacing={4}>
            <Gtk.GestureClick
                onReleased={() => n.actions.some((a) => a.id === "default") && invoke("default")}
            />
            <box spacing={10}>
                <label class="soft small" label={n.appName ?? ""} ellipsize={Pango.EllipsizeMode.END} />
                <label
                    class="soft small"
                    hexpand
                    xalign={0}
                    label={GLib.DateTime.new_from_unix_local(n.time).format("%H:%M")!}
                />
                <button class="round" tooltipText={t.close} onClicked={() => n.dismiss()}>
                    <image iconName="window-close-symbolic" pixelSize={14} />
                </button>
            </box>
            <label
                class="strong"
                xalign={0}
                label={n.summary}
                ellipsize={Pango.EllipsizeMode.END}
                maxWidthChars={36}
            />
            <label
                visible={Boolean(n.body)}
                xalign={0}
                useMarkup
                label={markup(n.body ?? "")}
                wrap
                wrapMode={Pango.WrapMode.WORD_CHAR}
                lines={4}
                ellipsize={Pango.EllipsizeMode.END}
                maxWidthChars={36}
            />
            <box class="actions" visible={actions.length > 0} spacing={8}>
                {actions.map((action) => (
                    <button class="pill-button" onClicked={() => invoke(action.id)}>
                        <label label={action.label} />
                    </button>
                ))}
            </box>
        </box>
    )
}

export default function NotificationPopups() {
    return (
        <window
            // У швидких налаштуваннях ті самі сповіщення вже є в журналі
            visible={createComputed(() => popups().length > 0 && opened() !== "quick")}
            name="notifications"
            namespace="notifications"
            class="popup"
            layer={Astal.Layer.OVERLAY}
            anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
            defaultWidth={-1}
            defaultHeight={-1}
            application={app}
        >
            <box class="notifications" orientation={Gtk.Orientation.VERTICAL} spacing={12} widthRequest={380}>
                <For each={popups}>
                    {(notification) => (
                        <box class="card" orientation={Gtk.Orientation.VERTICAL}>
                            <Notification notification={notification} />
                        </box>
                    )}
                </For>
            </box>
        </window>
    )
}
