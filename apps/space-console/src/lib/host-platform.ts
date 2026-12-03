export type ClientHostOs = 'macos' | 'windows' | 'linux';

export function detectClientHostOs(): ClientHostOs {
  if (typeof document !== 'undefined') {
    const shell = document.documentElement?.dataset?.hi0Shell;
    if (shell === 'windows') return 'windows';
    if (shell === 'macos') return 'macos';
  }
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
    if (ua.includes('win')) return 'windows';
    if (ua.includes('mac')) return 'macos';
  }
  return 'macos';
}

export function isWindowsDesktopShell(): boolean {
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.hi0Shell === 'windows') {
    return true;
  }
  if (typeof window !== 'undefined' && window.hi0Native?.platform === 'windows') {
    return true;
  }
  return false;
}

export function formatHostShortcut(key: string): string {
  return detectClientHostOs() === 'macos' ? `⌘${key}` : `Ctrl+${key}`;
}
