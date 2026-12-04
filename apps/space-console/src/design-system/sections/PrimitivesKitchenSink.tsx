import { useState } from 'react';
import {
  Check,
  FolderOpen,
  Info,
  KeyRound,
  Layers,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Input,
  PasswordField,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
  Tooltip,
} from '../../ui';

const BUTTON_VARIANTS = ['primary', 'secondary', 'ghost', 'danger'] as const;
const BUTTON_SIZES = [
  { id: 'sm', label: 'sm · 28px' },
  { id: 'md', label: 'md · 32px' },
  { id: 'lg', label: 'lg · 36px' },
] as const;

const BADGE_TONES = [
  { tone: 'neutral', label: 'Neutral' },
  { tone: 'info', label: 'Info' },
  { tone: 'success', label: 'Online' },
  { tone: 'warning', label: 'Locked' },
  { tone: 'danger', label: 'Error' },
] as const;

const RUNTIME_OPTIONS = [
  { value: 'local', label: 'Local Container' },
  { value: 'wsl', label: 'WSL2 DirectX 12' },
  { value: 'docker', label: 'Docker Desktop' },
  { value: 'cloud', label: 'Cloud Preview', disabled: true },
];

export function PrimitivesKitchenSink() {
  const [segment, setSegment] = useState('all');
  const [syncTheme, setSyncTheme] = useState(true);
  const [autoHandback, setAutoHandback] = useState(false);
  const [runtime, setRuntime] = useState('local');
  const [spaceName, setSpaceName] = useState('hi0-workspace');
  const [secret, setSecret] = useState('hi0-sk-demo-2026');
  const [notes, setNotes] = useState('Wayland 120 FPS · Cloud & Abyss');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  return (
    <div id="primitives" className="ks-root">
      <div className="ks-header">
        <div>
          <h3 className="hig-h3">官方组件原语矩阵 · 12 Primitives</h3>
          <span className="ks-spec-meta">
            <code>sm 28px</code> · <code>md 32px</code> · <code>lg 36px</code> · <code>radius 8 / 12 / 16px</code> · <code>src/ui</code>
          </span>
        </div>
        <div className="ks-header-actions">
          <Button
            size="sm"
            variant="secondary"
            loading={loadingDemo}
            onClick={() => {
              setLoadingDemo(true);
              window.setTimeout(() => setLoadingDemo(false), 1200);
            }}
          >
            测试 Loading
          </Button>
          {alertDismissed ? (
            <Button size="sm" variant="ghost" onClick={() => setAlertDismissed(false)}>
              恢复可关闭提示
            </Button>
          ) : null}
        </div>
      </div>

      {/* 1. Button Matrix */}
      <div className="hig-card ks-card">
        <div className="ks-card__head">
          <strong>Button</strong>
          <code>primary / secondary / ghost / danger × sm / md / lg / disabled / loading</code>
        </div>
        <div className="ks-matrix">
          <div className="ks-matrix__row ks-matrix__row--head">
            <span className="ks-matrix__label">State / Size</span>
            {BUTTON_VARIANTS.map((v) => (
              <span key={v} className="ks-matrix__col">
                {v}
              </span>
            ))}
          </div>
          {BUTTON_SIZES.map((sz) => (
            <div key={sz.id} className="ks-matrix__row">
              <span className="ks-matrix__label">{sz.label}</span>
              {BUTTON_VARIANTS.map((v) => (
                <div key={v} className="ks-matrix__cell">
                  <Button variant={v} size={sz.id}>
                    {v === 'primary'
                      ? '主要动作'
                      : v === 'secondary'
                        ? '次级操作'
                        : v === 'ghost'
                          ? '幽灵操作'
                          : '危险操作'}
                  </Button>
                </div>
              ))}
            </div>
          ))}
          <div className="ks-matrix__row">
            <span className="ks-matrix__label">disabled</span>
            {BUTTON_VARIANTS.map((v) => (
              <div key={v} className="ks-matrix__cell">
                <Button variant={v} size="md" disabled>
                  不可用
                </Button>
              </div>
            ))}
          </div>
          <div className="ks-matrix__row">
            <span className="ks-matrix__label">loading</span>
            {BUTTON_VARIANTS.map((v) => (
              <div key={v} className="ks-matrix__cell">
                <Button variant={v} size="md" loading>
                  处理中
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Badge + SegmentedControl + Switch + Tooltip */}
      <div className="hig-subgrid-2">
        <div className="hig-card ks-card">
          <div className="ks-card__head">
            <strong>Badge</strong>
            <code>neutral / info / success / warning / danger × sm / md</code>
          </div>
          <div className="ks-stack">
            <div className="hig-row-wrap">
              {BADGE_TONES.map(({ tone, label }) => (
                <Badge key={`md-${tone}`} tone={tone} size="md">
                  {label}
                </Badge>
              ))}
            </div>
            <div className="hig-row-wrap">
              {BADGE_TONES.map(({ tone, label }) => (
                <Badge
                  key={`sm-${tone}`}
                  tone={tone}
                  size="sm"
                  icon={
                    tone === 'success' ? (
                      <Check size={11} aria-hidden="true" />
                    ) : tone === 'danger' ? (
                      <ShieldAlert size={11} aria-hidden="true" />
                    ) : tone === 'info' ? (
                      <Info size={11} aria-hidden="true" />
                    ) : undefined
                  }
                >
                  {label}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <div className="hig-card ks-card">
          <div className="ks-card__head">
            <strong>SegmentedControl · Switch · Tooltip</strong>
            <code>32px / 28px</code>
          </div>
          <div className="ks-stack">
            <div className="hig-row-wrap">
              <SegmentedControl
                label="视图过滤"
                value={segment}
                onValueChange={setSegment}
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'apps', label: '应用' },
                  { value: 'agents', label: 'Agent' },
                ]}
              />
              <Tooltip content="悬停或聚焦触发 · 8px 浮层" side="top">
                <Button size="md" variant="secondary">
                  Tooltip 悬停
                </Button>
              </Tooltip>
            </div>
            <div className="hig-row-wrap ks-switch-row">
              <Switch checked={syncTheme} onCheckedChange={setSyncTheme} label="同步容器主题" />
              <Switch checked={autoHandback} onCheckedChange={setAutoHandback} label="自动交回" />
              <Switch checked disabled label="禁用开关" />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Form Controls: Input, PasswordField, Select, Textarea */}
      <div className="hig-card ks-card">
        <div className="ks-card__head">
          <strong>Input · PasswordField · Select · Textarea</strong>
          <code>32px control height · default / error / disabled</code>
        </div>
        <div className="ks-form-grid">
          <Input
            label="Space 名称"
            value={spaceName}
            onChange={(e) => setSpaceName(e.target.value)}
            placeholder="hi0-workspace"
            description="用于本地隔离工作区标识"
          />
          <Input
            label="错误状态"
            defaultValue="invalid/path"
            error="名称不能包含斜杠字符"
          />
          <Input
            label="禁用输入"
            defaultValue="read-only-runtime"
            disabled
          />
          <PasswordField
            label="API Key"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="输入密钥"
            description="仅保存在本机钥匙串"
          />
          <Select
            label="容器驱动"
            value={runtime}
            onValueChange={setRuntime}
            options={RUNTIME_OPTIONS}
            description="桌面 32px 触发器 · 28px 菜单项"
          />
          <Select
            label="禁用选择器"
            defaultValue="local"
            disabled
            options={RUNTIME_OPTIONS}
          />
        </div>
        <div className="ks-textarea-grid">
          <Textarea
            label="运行时备注"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="输入多行说明…"
          />
          <Textarea
            label="校验错误"
            defaultValue=""
            error="请填写至少 8 个字符"
            placeholder="必填字段…"
          />
        </div>
      </div>

      {/* 4. Alert Matrix */}
      <div className="hig-card ks-card">
        <div className="ks-card__head">
          <strong>Alert</strong>
          <code>info / success / warning / danger · 12px panel radius</code>
        </div>
        <div className="ks-alert-grid">
          <Alert tone="info" title="实时同步已开启">
            宿主机与容器内 GTK4、Foot PTY 与 WebApp SDK 自动保持 Cloud / Abyss 一致。
          </Alert>
          <Alert tone="success" title="MCP 通道已就绪">
            已连接本地工作台，延迟 1.4ms。
          </Alert>
          <Alert
            tone="warning"
            title="安全锁定生效中"
            open={!alertDismissed}
            onDismiss={() => setAlertDismissed(true)}
          >
            检测到登录或支付页面，已暂停 Agent 写入权限，需人工确认交回。
          </Alert>
          <Alert tone="danger" title="容器引擎未响应">
            请检查隔离环境状态后重试启动。
          </Alert>
        </div>
      </div>

      {/* 5. Dialog + EmptyState */}
      <div className="hig-subgrid-2">
        <div className="hig-card ks-card">
          <div className="ks-card__head">
            <strong>Dialog</strong>
            <code>16px surface radius · 28px close button</code>
          </div>
          <div className="ks-dialog-demo">
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="primary">打开确认对话框</Button>
              </DialogTrigger>
              <DialogContent
                title="授予目录访问权限"
                description="仅允许当前隔离容器以只读方式挂载选定文件夹。"
              >
                <div className="ks-dialog-body">
                  <Alert tone="info" title="范围受限">
                    不会访问宿主机其他目录或钥匙串数据。
                  </Alert>
                  <div className="ks-dialog-actions">
                    <DialogClose asChild>
                      <Button variant="secondary">取消</Button>
                    </DialogClose>
                    <Button variant="primary" onClick={() => setDialogOpen(false)}>
                      确认授权
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
            <div className="hig-row-wrap">
              <Badge tone="neutral" icon={<KeyRound size={11} aria-hidden="true" />}>
                ESC 关闭
              </Badge>
              <Badge tone="neutral" icon={<Layers size={11} aria-hidden="true" />}>
                z-index 5001
              </Badge>
              <Badge tone="neutral" icon={<Terminal size={11} aria-hidden="true" />}>
                焦点锁定
              </Badge>
            </div>
          </div>
        </div>

        <div className="hig-card ks-card">
          <div className="ks-card__head">
            <strong>EmptyState</strong>
            <code>44px icon well · 12px radius</code>
          </div>
          <EmptyState
            icon={<FolderOpen size={20} strokeWidth={1.75} aria-hidden="true" />}
            title="暂无运行中的容器应用"
            description="从启动台打开终端、浏览器或内置 Web App 即可在此查看实时窗口。"
            action={
              <>
                <Button size="sm" variant="primary">
                  打开终端
                </Button>
                <Button size="sm" variant="secondary">
                  浏览应用
                </Button>
              </>
            }
          />
        </div>
      </div>
    </div>
  );
}
