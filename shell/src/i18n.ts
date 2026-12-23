import GLib from "gi://GLib?version=2.0"

const en = {
    workspace: "Workspace",
    layout: "Keyboard layout",
    network: "Network",
    offline: "No network",
    wired: "Wired network",
    sound: "Sound",
    muted: "Sound is off",
    battery: "Battery",
}

const uk: typeof en = {
    workspace: "Робочий простір",
    layout: "Розкладка клавіатури",
    network: "Мережа",
    offline: "Немає мережі",
    wired: "Дротова мережа",
    sound: "Звук",
    muted: "Звук вимкнено",
    battery: "Батарея",
}

// Українська основна. Вибір мови з'явиться у швидких налаштуваннях
const language = GLib.getenv("SHELL_LANG") === "en" ? "en" : "uk"

export const t = language === "en" ? en : uk

export const formatDate = (date: Date) =>
    date.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" })
