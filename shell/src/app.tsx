import app from "ags/gtk4/app"
import { createBinding, For, This } from "ags"
import Bar from "./bar"
import * as niri from "./niri"
import style from "./style.css"

app.start({
    instanceName: "shell",
    css: style,
    gtkTheme: "Adwaita",
    iconTheme: "Adwaita",
    main() {
        niri.start()

        return (
            <For each={createBinding(app, "monitors")}>
                {(monitor) => (
                    <This this={app}>
                        <Bar monitor={monitor} />
                    </This>
                )}
            </For>
        )
    },
})
