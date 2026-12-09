#!/bin/sh
set -eu

mkdir -p /run/hi0-gui /var/lib/hi0-browser-profile /var/lib/hi0-hub /opt/hi0-apps /workspace/input /workspace/downloads /workspace/out /workspace/users/antigravity /workspace/users/eve
if [ -d /usr/local/lib/hi0/demo-assets ]; then
  cp -rn /usr/local/lib/hi0/demo-assets/. /workspace/input/ 2>/dev/null || cp -r /usr/local/lib/hi0/demo-assets/. /workspace/input/ 2>/dev/null || true
fi
mkdir -p \
  /opt/hi0-apps/opt \
  /opt/hi0-apps/user/bin \
  /opt/hi0-apps/user/apps \
  /opt/hi0-apps/user/applications \
  /opt/hi0-apps/user/icons \
  /opt/hi0-apps/user/debs \
  /opt/hi0-apps/user/npm-global/bin \
  /opt/hi0-apps/user/pipx \
  /opt/hi0-apps/user/python/bin \
  /opt/hi0-apps/user/R/library \
  /opt/hi0-apps/user/uv/tools \
  /opt/hi0-apps/user/uv/cache \
  /opt/hi0-apps/user/bun/bin

chown -R guiuser:hi0ws /run/hi0-gui /var/lib/hi0-browser-profile /opt/hi0-apps /workspace
chmod 0700 /run/hi0-gui /var/lib/hi0-browser-profile
chmod 2775 /workspace /workspace/input /workspace/downloads /workspace/out /workspace/users /workspace/users/antigravity /workspace/users/eve
chmod -R g+rwX /workspace/input /workspace/out 2>/dev/null || true

link_persist_dir() {
  src="$1"
  dst="$2"
  mkdir -p "$(dirname "$dst")"
  if [ -L "$dst" ]; then
    ln -sfn "$src" "$dst"
  elif [ ! -e "$dst" ]; then
    ln -s "$src" "$dst"
  fi
}
link_persist_dir /workspace/downloads /home/guiuser/Downloads
link_persist_dir /opt/hi0-apps/user/applications /home/guiuser/.local/share/applications
link_persist_dir /opt/hi0-apps/user/icons /home/guiuser/.local/share/icons
chown -h guiuser:hi0ws /home/guiuser/Downloads /home/guiuser/.local/share/applications /home/guiuser/.local/share/icons 2>/dev/null || true
if [ -d /home/guiuser/.config ]; then
  chown -R guiuser:hi0ws /home/guiuser/.config || true
fi

mkdir -p /etc/chromium/policies/managed
cat > /etc/chromium/policies/managed/hi0-policy.json <<'EOF'
{
  "PasswordManagerEnabled": false,
  "AutofillCreditCardEnabled": false,
  "AutofillAddressEnabled": false,
  "OfferTranslateEnabled": false,
  "PromotionalTabsEnabled": false,
  "PasswordLeakDetectionEnabled": false
}
EOF
chmod 644 /etc/chromium/policies/managed/hi0-policy.json

if [ -d /dev/shm ]; then
  chmod 1777 /dev/shm || true
fi

# Start Wayland compositor (wlandr :48080) + guest_launcher.py (:48081) as guiuser in background
su -s /bin/sh guiuser -c '
  set -eu
  export HOME=/home/guiuser
  export PATH="/opt/hi0-apps/user/bin:/home/guiuser/.local/bin:/usr/local/bin:/usr/bin:/bin"
  export XDG_CONFIG_HOME=/home/guiuser/.config
  export XDG_RUNTIME_DIR=/run/hi0-gui
  export XDG_SESSION_TYPE=wayland
  export XDG_CURRENT_DESKTOP=GNOME
  export XDG_SESSION_DESKTOP=gnome
  export DESKTOP_SESSION=gnome
  export WAYLAND_DISPLAY=wayland-0
  export HI0_HUB_PORT=8080
  export LANG=C.UTF-8
  export LC_ALL=C.UTF-8
  export GTK_A11Y=atspi
  export GTK_MODULES=gail:atk-bridge
  export NO_AT_BRIDGE=0
  export QT_ACCESSIBILITY=1
  export QT_LINUX_ACCESSIBILITY_ALWAYS_ON=1
  export ACCESSIBILITY_ENABLED=1
  export MOZ_ENABLE_WAYLAND=1
  export GDK_BACKEND=wayland
  export GSK_RENDERER=cairo
  export ADW_DISABLE_PORTAL=1
  export ELECTRON_OZONE_PLATFORM_HINT=auto
  export QT_QPA_PLATFORM=wayland
  export SDL_VIDEODRIVER=wayland

  exec dbus-run-session -- sh -c '\''
    set -eu
    if command -v gsettings >/dev/null 2>&1; then
      gsettings set org.gnome.desktop.interface color-scheme prefer-dark >/dev/null 2>&1 || true
      gsettings set org.gnome.desktop.interface toolkit-accessibility true >/dev/null 2>&1 || true
      gsettings set org.gnome.desktop.interface accent-color blue >/dev/null 2>&1 || true
      gsettings set org.gnome.desktop.interface font-name "Inter 10" >/dev/null 2>&1 || true
      gsettings set org.gnome.desktop.interface monospace-font-name "JetBrains Mono 10" >/dev/null 2>&1 || true
      gsettings set org.gnome.desktop.wm.preferences button-layout ":" >/dev/null 2>&1 || true
    fi
    if [ -x /usr/libexec/at-spi-bus-launcher ]; then
      /usr/libexec/at-spi-bus-launcher --launch-immediately >/tmp/hi0-atspi.log 2>&1 &
      sleep 0.2
      dbus-send --session --dest=org.a11y.Bus --print-reply /org/a11y/bus org.freedesktop.DBus.Properties.Set string:org.a11y.Status string:IsEnabled variant:boolean:true >/dev/null 2>&1 || true
    fi
    if command -v pulseaudio >/dev/null 2>&1; then
      pulseaudio --start --exit-idle-time=-1 --disallow-exit --log-target=file:/tmp/hi0-pulse.log >/dev/null 2>&1 || true
      if command -v pactl >/dev/null 2>&1; then
        pactl list short sinks 2>/dev/null | grep -q hi0_dummy || pactl load-module module-null-sink sink_name=hi0_dummy sink_properties=device.description=Hi0_Dummy_Audio >/dev/null 2>&1 || true
        pactl set-default-sink hi0_dummy >/dev/null 2>&1 || true
      fi
    fi

    wlandr --profile session --lodpi --host 127.0.0.1 --port 48080 --display wayland-0 --xwayland off >/tmp/hi0-wlandr.log 2>&1 &

    i=0
    while [ ! -S /run/hi0-gui/wayland-0 ] && [ "$i" -lt 100 ]; do
      sleep 0.1
      i=$((i + 1))
    done

    rm -f /var/lib/hi0-browser-profile/SingletonLock /var/lib/hi0-browser-profile/SingletonSocket /var/lib/hi0-browser-profile/SingletonCookie

    exec python3 /usr/local/lib/hi0/guest_launcher.py
  '\''
' >/tmp/hi0-guest.log 2>&1 &

# Wait briefly for guest_launcher.py to bind :48081 before exposing Hub on :8080
i=0
while [ "$i" -lt 80 ]; do
  if curl -fsS http://127.0.0.1:48081/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.1
  i=$((i + 1))
done

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export HI0_CLOUD_LOCAL=1
export HI0_DEMO_MODE=1
export HI0_HUB_HOST=0.0.0.0
export HI0_HUB_PORT=8080
export HI0_VM_DISPLAY_PORT=48080
export HI0_VM_LAUNCHER_PORT=48081
export HI0_DATA_DIR=/var/lib/hi0-hub
export HI0_WORKSPACE_DIR=/workspace
export HI0_CONSOLE_DIST=/opt/hi0-console
export HI0_ALLOWED_HOSTS="${HI0_ALLOWED_HOSTS:-*}"
export HI0_ALLOWED_ORIGINS="${HI0_ALLOWED_ORIGINS:-.hi0.app,.workers.dev,.vercel.run,.vercel.app,localhost,127.0.0.1}"
if [ -n "${HI0_ALLOWED_FRAME_ANCESTORS:-}" ]; then
  export HI0_ALLOWED_FRAME_ANCESTORS
fi
if [ -n "${HI0_EXTERNAL_AGENT_IDLE_YIELD_MS:-}" ]; then
  export HI0_EXTERNAL_AGENT_IDLE_YIELD_MS
fi

umask 002
exec node /opt/hi0-hub/dist/cli.js
