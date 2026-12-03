# Persistent user-installed CLI tools, Linux apps & package ecosystems (/opt/hi0-apps/user)
export HI0_USER_APPS_DIR="/opt/hi0-apps/user"
export NPM_CONFIG_PREFIX="$HI0_USER_APPS_DIR/npm-global"
export PIPX_HOME="$HI0_USER_APPS_DIR/pipx"
export PIPX_BIN_DIR="$HI0_USER_APPS_DIR/bin"
export UV_TOOL_DIR="$HI0_USER_APPS_DIR/uv/tools"
export UV_TOOL_BIN_DIR="$HI0_USER_APPS_DIR/bin"
export UV_CACHE_DIR="$HI0_USER_APPS_DIR/uv/cache"
export BUN_INSTALL="$HI0_USER_APPS_DIR/bun"
export PYTHONUSERBASE="$HI0_USER_APPS_DIR/python"
export PIP_USER=1
export PIP_BREAK_SYSTEM_PACKAGES=1
export R_LIBS_USER="${R_LIBS_USER:-$HI0_USER_APPS_DIR/R/library}"

# Pure-Wayland / container-friendly GUI runtime hints for user-installed & Agent-built apps
export XDG_CURRENT_DESKTOP="${XDG_CURRENT_DESKTOP:-GNOME}"
export XDG_SESSION_DESKTOP="${XDG_SESSION_DESKTOP:-gnome}"
export DESKTOP_SESSION="${DESKTOP_SESSION:-gnome}"
export ELECTRON_OZONE_PLATFORM_HINT="${ELECTRON_OZONE_PLATFORM_HINT:-auto}"
export APPIMAGE_EXTRACT_AND_RUN="${APPIMAGE_EXTRACT_AND_RUN:-1}"
export QT_QPA_PLATFORM="${QT_QPA_PLATFORM:-wayland}"
export SDL_VIDEODRIVER="${SDL_VIDEODRIVER:-wayland}"

case ":$PATH:" in
  *":$HI0_USER_APPS_DIR/bin:"*) ;;
  *) export PATH="$HI0_USER_APPS_DIR/bin:$PYTHONUSERBASE/bin:$NPM_CONFIG_PREFIX/bin:$BUN_INSTALL/bin:$HOME/.local/bin:$PATH" ;;
esac

# WSL2 DirectX 12 vGPU & CUDA passthrough (/dev/dxg + /usr/lib/wsl/lib)
if [ -c /dev/dxg ] && [ -d /usr/lib/wsl/lib ]; then
  case ":$PATH:" in
    *":/usr/lib/wsl/lib:"*) ;;
    *) export PATH="$PATH:/usr/lib/wsl/lib" ;;
  esac
  if [ "${HI0_GPU:-auto}" != "software" ] && [ "${HI0_GPU:-auto}" != "off" ] && [ -f /usr/lib/wsl/lib/libd3d12.so ]; then
    export GALLIUM_DRIVER="${GALLIUM_DRIVER:-d3d12}"
    case ":${LD_LIBRARY_PATH:-}:" in
      *":/usr/lib/wsl/lib:"*) ;;
      *) export LD_LIBRARY_PATH="/usr/lib/wsl/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ;;
    esac
  fi
fi
