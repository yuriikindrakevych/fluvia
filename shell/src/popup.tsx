import app from "ags/gtk4/app"
import Astal from "gi://Astal?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import Graphene from "gi://Graphene?version=1.0"
import Gtk from "gi://Gtk?version=4.0"
import { createState } from "ags"

export type PopupName = "launcher" | "quick" | "session" | "accounts" | "projects" | "agents"

const [opened, setOpened] = createState<PopupName | null>(null)

export { opened }
export const close = () => setOpened(null)
export const toggle = (name: PopupName) => setOpened((current) => (current === name ? null : name))

type Props = {
    name: PopupName
    halign: Gtk.Align
    valign: Gtk.Align
    children: JSX.Element
    onShow?: () => void
    onHide?: () => void
}

/** Вікно на весь екран: ловить клік повз картку й клавішу Escape */
export default function Popup({ name, halign, valign, children, onShow, onHide }: Props) {
    const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor
    let card: Gtk.Box
    let window: Astal.Window

    return (
        <window
            $={(self) => (window = self)}
            visible={opened((current) => current === name)}
            onNotifyVisible={({ visible }) => (visible ? onShow?.() : onHide?.())}
            name={name}
            namespace={name}
            class="popup"
            layer={Astal.Layer.OVERLAY}
            keymode={Astal.Keymode.EXCLUSIVE}
            anchor={TOP | BOTTOM | LEFT | RIGHT}
            application={app}
        >
            <Gtk.EventControllerKey
                propagationPhase={Gtk.PropagationPhase.CAPTURE}
                onKeyPressed={(_, key) => {
                    if (key !== Gdk.KEY_Escape) return false
                    close()
                    return true
                }}
            />
            <Gtk.GestureClick
                onPressed={(_, _count, x, y) => {
                    const [, bounds] = card.compute_bounds(window)
                    if (!bounds.contains_point(new Graphene.Point({ x, y }))) close()
                }}
            />
            <box $={(self) => (card = self)} halign={halign} valign={valign}>
                {children}
            </box>
        </window>
    )
}
