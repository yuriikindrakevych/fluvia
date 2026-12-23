// Повідомляє оболонку про коротке натискання самої клавіші Super.
// niri 26.04 призначає дії лише на натискання, тому Super без іншої клавіші він не розпізнає.
// Служба тільки слухає клавіатуру: нічого не перехоплює, не зберігає і не передає,
// крім одного байта «Super натиснуто» у /run/super-tap/socket.

#include <dirent.h>
#include <err.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#define TAP_MS 600
#define MAX_CLIENTS 8
#define BIT(set, n) (set[(n) / 8] |= 1 << ((n) % 8))

enum kind { INPUT, LISTENER, HOTPLUG };

static const char *input_dir = "/dev/input";
static int epoll_fd;
static int clients[MAX_CLIENTS];
static bool opened[1024];
static int device_number[1024];

static bool held, tap;
static long long pressed_at;

static void watch(int fd, enum kind kind) {
    struct epoll_event event = {.events = EPOLLIN, .data.u64 = (unsigned long long)kind << 32 | (unsigned)fd};
    if (epoll_ctl(epoll_fd, EPOLL_CTL_ADD, fd, &event) < 0) err(1, "epoll_ctl");
}

// Рухи миші й тачпада ядро відкидає саме, щоб служба не прокидалась без потреби
static void ignore_motion(int fd) {
    unsigned char types[EV_CNT / 8 + 1] = {0}, wheel[REL_CNT / 8 + 1] = {0};
    BIT(types, EV_KEY);
    BIT(types, EV_REL);
    BIT(wheel, REL_WHEEL);
    BIT(wheel, REL_HWHEEL);
    struct input_mask mask = {.type = EV_SYN, .codes_size = sizeof types, .codes_ptr = (unsigned long)types};
    ioctl(fd, EVIOCSMASK, &mask);
    mask = (struct input_mask){.type = EV_REL, .codes_size = sizeof wheel, .codes_ptr = (unsigned long)wheel};
    ioctl(fd, EVIOCSMASK, &mask);
}

static void open_device(const char *name) {
    int number;
    char path[300];
    if (sscanf(name, "event%d", &number) != 1 || number < 0 || number >= 1024 || opened[number]) return;
    snprintf(path, sizeof path, "%s/%s", input_dir, name);
    // Права з'являються трохи пізніше за сам файл, тоді спробуємо ще раз через IN_ATTRIB
    int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) return;
    if (fd >= 1024) {
        close(fd);
        return;
    }
    ignore_motion(fd);
    opened[number] = true;
    device_number[fd] = number;
    watch(fd, INPUT);
}

static void send_tap(void) {
    for (int i = 0; i < MAX_CLIENTS; i++) {
        if (clients[i] < 0) continue;
        if (send(clients[i], "\1", 1, MSG_NOSIGNAL | MSG_DONTWAIT) == 1) continue;
        close(clients[i]);
        clients[i] = -1;
    }
}

static void handle(const struct input_event *event) {
    bool super = event->type == EV_KEY && (event->code == KEY_LEFTMETA || event->code == KEY_RIGHTMETA);
    long long now = event->input_event_sec * 1000LL + event->input_event_usec / 1000;

    if (super && event->value == 1) {
        tap = !held;
        held = true;
        pressed_at = now;
    } else if (super && event->value == 0) {
        if (tap && now - pressed_at <= TAP_MS) send_tap();
        held = tap = false;
    } else if ((event->type == EV_KEY && event->value != 0) || event->type == EV_REL) {
        if (!super) tap = false;
    }
}

static void read_input(int fd) {
    struct input_event events[64];
    ssize_t size;
    while ((size = read(fd, events, sizeof events)) > 0)
        for (size_t i = 0; i < size / sizeof *events; i++) handle(&events[i]);
    if (size < 0 && (errno == EAGAIN || errno == EINTR)) return;
    // Пристрій від'єднали
    opened[device_number[fd]] = false;
    held = tap = false;
    close(fd);
}

static void read_hotplug(int fd) {
    char buffer[4096] __attribute__((aligned(__alignof__(struct inotify_event))));
    ssize_t size = read(fd, buffer, sizeof buffer);
    for (char *p = buffer; size > 0 && p < buffer + size;) {
        struct inotify_event *event = (struct inotify_event *)p;
        if (event->len) open_device(event->name);
        p += sizeof *event + event->len;
    }
}

static void accept_client(int listener) {
    int fd = accept4(listener, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
    if (fd < 0) return;
    for (int i = 0; i < MAX_CLIENTS; i++) {
        char byte;
        // Закриті з того боку з'єднання звільняємо, щойно потрібне місце
        if (clients[i] >= 0 && recv(clients[i], &byte, 1, MSG_DONTWAIT) == 0) {
            close(clients[i]);
            clients[i] = -1;
        }
        if (clients[i] < 0) {
            clients[i] = fd;
            return;
        }
    }
    close(fd);
}

static int listen_on(const char *path) {
    struct sockaddr_un address = {.sun_family = AF_UNIX};
    if (strlen(path) >= sizeof address.sun_path) errx(1, "socket path is too long");
    strcpy(address.sun_path, path);
    unlink(path);
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0 || bind(fd, (struct sockaddr *)&address, sizeof address) < 0 || listen(fd, 4) < 0)
        err(1, "%s", path);
    if (chmod(path, 0666) < 0) err(1, "chmod");
    return fd;
}

int main(int argc, char **argv) {
    const char *socket_path = argc > 1 ? argv[1] : "/run/super-tap/socket";
    if (argc > 2) input_dir = argv[2];
    memset(clients, -1, sizeof clients);

    epoll_fd = epoll_create1(EPOLL_CLOEXEC);
    int hotplug = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
    if (epoll_fd < 0 || hotplug < 0) err(1, "init");
    if (inotify_add_watch(hotplug, input_dir, IN_CREATE | IN_ATTRIB) < 0) err(1, "%s", input_dir);
    watch(hotplug, HOTPLUG);
    watch(listen_on(socket_path), LISTENER);

    DIR *directory = opendir(input_dir);
    if (!directory) err(1, "%s", input_dir);
    for (struct dirent *entry; (entry = readdir(directory));) open_device(entry->d_name);
    closedir(directory);

    for (;;) {
        struct epoll_event events[16];
        int count = epoll_wait(epoll_fd, events, 16, -1);
        if (count < 0 && errno != EINTR) err(1, "epoll_wait");
        for (int i = 0; i < count; i++) {
            int fd = (int)(events[i].data.u64 & 0xffffffff);
            switch ((enum kind)(events[i].data.u64 >> 32)) {
            case INPUT: read_input(fd); break;
            case HOTPLUG: read_hotplug(fd); break;
            case LISTENER: accept_client(fd); break;
            }
        }
    }
}
