import { t, type MessageKey } from '../i18n';

export type WorkspaceFileKind =
  | 'preview'
  | 'browser'
  | 'video'
  | 'editor'
  | 'installer'
  | 'archive'
  | 'binary';

export type EditorLanguage =
  | 'markdown'
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'json'
  | 'yaml'
  | 'shell'
  | 'css'
  | 'html'
  | 'rust'
  | 'go'
  | 'c'
  | 'sql'
  | 'text';

export interface WorkspaceFileClassification {
  kind: WorkspaceFileKind;
  ext: string;
  label: string;
  canExtract: boolean;
  canInstallInHi0: boolean;
  isCode: boolean;
  isMarkdown: boolean;
  language: EditorLanguage;
}

const COMPOUND_ARCHIVE_EXTS = [
  '.tar.gz',
  '.tar.xz',
  '.tar.bz2',
  '.tar.zst',
] as const;

const EXTRACTABLE_ARCHIVE_EXTS = new Set<string>([
  '.tar.gz',
  '.tgz',
  '.tar.xz',
  '.txz',
  '.tar.bz2',
  '.tbz2',
  '.tar.zst',
  '.tzst',
  '.tar',
  '.zip',
]);

const OTHER_ARCHIVE_EXTS = new Set<string>(['.gz', '.bz2', '.xz', '.zst', '.7z', '.rar']);

const INSTALLER_EXTS = new Set<string>(['.deb', '.appimage']);

export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.ico', '.avif']);
export const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi', '.ogv']);
export const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac']);
export const HTML_EXTS = new Set(['.html', '.htm']);

export const PREVIEW_EXTS = new Set<string>([
  ...IMAGE_EXTS,
  ...AUDIO_EXTS,
  '.pdf',
  '.csv',
  '.tsv',
]);

const MARKDOWN_EXTS = new Set<string>(['.md', '.markdown', '.mdx']);

const PLAIN_TEXT_EXTS = new Set<string>([
  '.txt',
  '.text',
  '.log',
  '.out',
  '.rst',
  '.org',
  '.tex',
  '.bib',
  '.diff',
  '.patch',
  '.srt',
  '.vtt',
]);

const CODE_LANGUAGE_BY_EXT: Record<string, { lang: EditorLanguage; label?: string; labelKey?: MessageKey }> = {
  '.ts': { lang: 'typescript', label: 'TypeScript' },
  '.tsx': { lang: 'typescript', label: 'TSX' },
  '.mts': { lang: 'typescript', label: 'TypeScript' },
  '.cts': { lang: 'typescript', label: 'TypeScript' },
  '.js': { lang: 'javascript', label: 'JavaScript' },
  '.jsx': { lang: 'javascript', label: 'JSX' },
  '.mjs': { lang: 'javascript', label: 'JavaScript' },
  '.cjs': { lang: 'javascript', label: 'JavaScript' },
  '.py': { lang: 'python', label: 'Python' },
  '.pyi': { lang: 'python', label: 'Python' },
  '.json': { lang: 'json', label: 'JSON' },
  '.jsonc': { lang: 'json', label: 'JSONC' },
  '.jsonl': { lang: 'json', label: 'JSONL' },
  '.ndjson': { lang: 'json', label: 'NDJSON' },
  '.yaml': { lang: 'yaml', label: 'YAML' },
  '.yml': { lang: 'yaml', label: 'YAML' },
  '.toml': { lang: 'yaml', label: 'TOML' },
  '.ini': { lang: 'yaml', label: 'INI' },
  '.conf': { lang: 'yaml', labelKey: 'fileTypes.config' },
  '.cfg': { lang: 'yaml', labelKey: 'fileTypes.config' },
  '.env': { lang: 'shell', label: 'Env' },
  '.properties': { lang: 'yaml', label: 'Properties' },
  '.sh': { lang: 'shell', label: 'Shell' },
  '.bash': { lang: 'shell', label: 'Bash' },
  '.zsh': { lang: 'shell', label: 'Zsh' },
  '.fish': { lang: 'shell', label: 'Fish' },
  '.ps1': { lang: 'shell', label: 'PowerShell' },
  '.css': { lang: 'css', label: 'CSS' },
  '.scss': { lang: 'css', label: 'SCSS' },
  '.sass': { lang: 'css', label: 'Sass' },
  '.less': { lang: 'css', label: 'Less' },
  '.xml': { lang: 'html', label: 'XML' },
  '.xsl': { lang: 'html', label: 'XSL' },
  '.vue': { lang: 'html', label: 'Vue' },
  '.svelte': { lang: 'html', label: 'Svelte' },
  '.astro': { lang: 'html', label: 'Astro' },
  '.rs': { lang: 'rust', label: 'Rust' },
  '.go': { lang: 'go', label: 'Go' },
  '.c': { lang: 'c', label: 'C' },
  '.h': { lang: 'c', label: 'C Header' },
  '.cpp': { lang: 'c', label: 'C++' },
  '.cc': { lang: 'c', label: 'C++' },
  '.cxx': { lang: 'c', label: 'C++' },
  '.hpp': { lang: 'c', label: 'C++ Header' },
  '.java': { lang: 'c', label: 'Java' },
  '.kt': { lang: 'c', label: 'Kotlin' },
  '.kts': { lang: 'c', label: 'Kotlin' },
  '.swift': { lang: 'c', label: 'Swift' },
  '.cs': { lang: 'c', label: 'C#' },
  '.php': { lang: 'javascript', label: 'PHP' },
  '.rb': { lang: 'python', label: 'Ruby' },
  '.lua': { lang: 'javascript', label: 'Lua' },
  '.r': { lang: 'python', label: 'R' },
  '.sql': { lang: 'sql', label: 'SQL' },
  '.graphql': { lang: 'javascript', label: 'GraphQL' },
  '.gql': { lang: 'javascript', label: 'GraphQL' },
  '.proto': { lang: 'c', label: 'Protobuf' },
  '.tf': { lang: 'yaml', label: 'Terraform' },
  '.zig': { lang: 'rust', label: 'Zig' },
  '.dart': { lang: 'c', label: 'Dart' },
  '.dockerfile': { lang: 'shell', label: 'Dockerfile' },
  '.gitignore': { lang: 'text', label: 'Gitignore' },
  '.gitattributes': { lang: 'text', label: 'Git Attributes' },
  '.dockerignore': { lang: 'text', label: 'Dockerignore' },
  '.editorconfig': { lang: 'yaml', label: 'EditorConfig' },
  '.npmrc': { lang: 'yaml', label: 'NPM Config' },
  '.eslintrc': { lang: 'json', label: 'ESLint' },
  '.prettierrc': { lang: 'json', label: 'Prettier' },
  '.babelrc': { lang: 'json', label: 'Babel' },
  '.cmake': { lang: 'shell', label: 'CMake' },
  '.gradle': { lang: 'c', label: 'Gradle' },
};

const EXTENSIONLESS_TEXT_NAMES: Record<
  string,
  { lang: EditorLanguage; label?: string; labelKey?: MessageKey; isCode: boolean }
> = {
  readme: { lang: 'markdown', label: 'Markdown', isCode: false },
  license: { lang: 'text', labelKey: 'fileTypes.plainText', isCode: false },
  licence: { lang: 'text', labelKey: 'fileTypes.plainText', isCode: false },
  copying: { lang: 'text', labelKey: 'fileTypes.plainText', isCode: false },
  changelog: { lang: 'markdown', label: 'Markdown', isCode: false },
  makefile: { lang: 'shell', label: 'Makefile', isCode: true },
  dockerfile: { lang: 'shell', label: 'Dockerfile', isCode: true },
  containerfile: { lang: 'shell', label: 'Containerfile', isCode: true },
  procfile: { lang: 'shell', label: 'Procfile', isCode: true },
  gemfile: { lang: 'python', label: 'Ruby', isCode: true },
  rakefile: { lang: 'python', label: 'Ruby', isCode: true },
  justfile: { lang: 'shell', label: 'Justfile', isCode: true },
  hosts: { lang: 'text', labelKey: 'fileTypes.plainText', isCode: true },
  '.env': { lang: 'shell', label: 'Env', isCode: true },
  '.bashrc': { lang: 'shell', label: 'Shell', isCode: true },
  '.zshrc': { lang: 'shell', label: 'Shell', isCode: true },
  '.profile': { lang: 'shell', label: 'Shell', isCode: true },
  '.bash_profile': { lang: 'shell', label: 'Shell', isCode: true },
  '.gitconfig': { lang: 'yaml', label: 'Git Config', isCode: true },
  '.gitignore': { lang: 'text', label: 'Gitignore', isCode: true },
  '.vimrc': { lang: 'text', label: 'Vim', isCode: true },
};

const BINARY_LABEL_KEYS: Record<string, MessageKey | 'WebAssembly'> = {
  '.dmg': 'fileTypes.binary.dmg',
  '.pkg': 'fileTypes.binary.pkg',
  '.exe': 'fileTypes.binary.exe',
  '.msi': 'fileTypes.binary.msi',
  '.iso': 'fileTypes.binary.iso',
  '.img': 'fileTypes.binary.img',
  '.bin': 'fileTypes.binary.bin',
  '.so': 'fileTypes.binary.so',
  '.dylib': 'fileTypes.binary.dylib',
  '.dll': 'fileTypes.binary.dylib',
  '.wasm': 'WebAssembly',
  '.jar': 'fileTypes.binary.jar',
  '.sqlite': 'fileTypes.binary.sqlite',
  '.db': 'fileTypes.binary.db',
  '.parquet': 'fileTypes.binary.parquet',
  '.docx': 'fileTypes.binary.docx',
  '.xlsx': 'fileTypes.binary.xlsx',
  '.pptx': 'fileTypes.binary.pptx',
  '.woff': 'fileTypes.binary.font',
  '.woff2': 'fileTypes.binary.font',
  '.ttf': 'fileTypes.binary.font',
  '.otf': 'fileTypes.binary.font',
};

export function extractFileExtension(nameOrPath: string): string {
  const base = nameOrPath.split('/').pop() ?? nameOrPath;
  const lower = base.toLowerCase();
  for (const compound of COMPOUND_ARCHIVE_EXTS) {
    if (lower.endsWith(compound)) return compound;
  }
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return '';
  return lower.slice(dot);
}

export function classifyWorkspaceFile(nameOrPath: string): WorkspaceFileClassification {
  const base = (nameOrPath.split('/').pop() ?? nameOrPath).trim();
  const lowerBase = base.toLowerCase();
  const ext = extractFileExtension(base);

  if (INSTALLER_EXTS.has(ext)) {
    return {
      kind: 'installer',
      ext,
      label: ext === '.deb' ? t('fileTypes.installer.deb') : t('fileTypes.installer.appimage'),
      canExtract: false,
      canInstallInHi0: true,
      isCode: false,
      isMarkdown: false,
      language: 'text',
    };
  }

  if (EXTRACTABLE_ARCHIVE_EXTS.has(ext) || OTHER_ARCHIVE_EXTS.has(ext)) {
    const cleanTag = ext.replace(/^\./, '').toUpperCase();
    const canExtract = EXTRACTABLE_ARCHIVE_EXTS.has(ext);
    return {
      kind: 'archive',
      ext,
      label: t('fileTypes.archive', { tag: cleanTag }),
      canExtract,
      canInstallInHi0: canExtract,
      isCode: false,
      isMarkdown: false,
      language: 'text',
    };
  }

  if (HTML_EXTS.has(ext)) {
    return {
      kind: 'browser',
      ext,
      label: 'HTML',
      canExtract: false,
      canInstallInHi0: false,
      isCode: true,
      isMarkdown: false,
      language: 'html',
    };
  }

  if (VIDEO_EXTS.has(ext)) {
    return {
      kind: 'video',
      ext,
      label: t('fileTypes.video'),
      canExtract: false,
      canInstallInHi0: false,
      isCode: false,
      isMarkdown: false,
      language: 'text',
    };
  }

  if (PREVIEW_EXTS.has(ext)) {
    let label = t('fileTypes.previewFile');
    let language: EditorLanguage = 'text';
    let isCode = false;
    if (IMAGE_EXTS.has(ext)) {
      label = ext === '.svg' ? t('fileTypes.svg') : t('fileTypes.image');
      if (ext === '.svg') {
        language = 'html';
        isCode = true;
      }
    } else if (AUDIO_EXTS.has(ext)) {
      label = t('fileTypes.audio');
    } else if (ext === '.pdf') {
      label = t('fileTypes.pdf');
    } else if (ext === '.csv' || ext === '.tsv') {
      label = ext.slice(1).toUpperCase();
    }
    return {
      kind: 'preview',
      ext,
      label,
      canExtract: false,
      canInstallInHi0: false,
      isCode,
      isMarkdown: false,
      language,
    };
  }

  if (MARKDOWN_EXTS.has(ext)) {
    return {
      kind: 'editor',
      ext,
      label: 'Markdown',
      canExtract: false,
      canInstallInHi0: false,
      isCode: false,
      isMarkdown: true,
      language: 'markdown',
    };
  }

  if (PLAIN_TEXT_EXTS.has(ext)) {
    return {
      kind: 'editor',
      ext,
      label: ext === '.log' ? t('fileTypes.log') : t('fileTypes.plainText'),
      canExtract: false,
      canInstallInHi0: false,
      isCode: ext === '.diff' || ext === '.patch' || ext === '.log',
      isMarkdown: false,
      language: 'text',
    };
  }

  if (ext && CODE_LANGUAGE_BY_EXT[ext]) {
    const info = CODE_LANGUAGE_BY_EXT[ext];
    return {
      kind: 'editor',
      ext,
      label: info.labelKey ? t(info.labelKey) : (info.label ?? ext.slice(1).toUpperCase()),
      canExtract: false,
      canInstallInHi0: false,
      isCode: true,
      isMarkdown: false,
      language: info.lang,
    };
  }

  if (EXTENSIONLESS_TEXT_NAMES[lowerBase]) {
    const info = EXTENSIONLESS_TEXT_NAMES[lowerBase];
    return {
      kind: 'editor',
      ext,
      label: info.labelKey ? t(info.labelKey) : (info.label ?? t('fileTypes.plainText')),
      canExtract: false,
      canInstallInHi0: false,
      isCode: info.isCode,
      isMarkdown: info.lang === 'markdown',
      language: info.lang,
    };
  }

  // Dot-files like .env.local, .env.production
  if (lowerBase.startsWith('.env.')) {
    return {
      kind: 'editor',
      ext,
      label: 'Env',
      canExtract: false,
      canInstallInHi0: false,
      isCode: true,
      isMarkdown: false,
      language: 'shell',
    };
  }

  const binaryKey = BINARY_LABEL_KEYS[ext];
  const binaryLabel = binaryKey
    ? binaryKey === 'WebAssembly'
      ? 'WebAssembly'
      : t(binaryKey)
    : ext
      ? t('fileTypes.binary.extFile', { ext: ext.slice(1).toUpperCase() })
      : t('fileTypes.binary.bin');

  return {
    kind: 'binary',
    ext,
    label: binaryLabel,
    canExtract: false,
    canInstallInHi0: false,
    isCode: false,
    isMarkdown: false,
    language: 'text',
  };
}

export function isEditableInTextEditor(nameOrPath: string): boolean {
  const info = classifyWorkspaceFile(nameOrPath);
  if (info.kind === 'editor') return true;
  // Allow editing HTML / SVG / CSV / TSV explicitly from the text editor explorer
  return info.ext === '.html' || info.ext === '.htm' || info.ext === '.svg' || info.ext === '.csv' || info.ext === '.tsv';
}
