import { useState } from 'react';
import { Check, FolderOpen, Info, ShieldAlert } from 'lucide-react';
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
import { CodeBlock } from './FoundationsPages';

export const COMPONENT_LIST = [
  { id: 'components/button', name: 'Button', height: '28 / 32 / 36px', summary: '主、次、幽灵、危险四态动作按钮，支持禁用与加载态。' },
  { id: 'components/badge', name: 'Badge', height: '20 / 22px', summary: '五种语义柔和状态胶囊，用于模式与状态标识。' },
  { id: 'components/alert', name: 'Alert', height: '12px radius', summary: '内联信息、成功、警示、错误提示面板，支持关闭。' },
  { id: 'components/input', name: 'Input', height: '32px', summary: '单行文本输入框，内置标签、辅助描述与错误校验。' },
  { id: 'components/textarea', name: 'Textarea', height: '88px min', summary: '多行文本输入域，支持垂直拉伸、焦点环与错误校验。' },
  { id: 'components/password', name: 'PasswordField', height: '32px', summary: '密钥与密码输入，支持原地显隐切换。' },
  { id: 'components/select', name: 'Select', height: '32px / 28px item', summary: '单选下拉选择器，12px 浮层面板与 28px 桌面菜单项。' },
  { id: 'components/switch', name: 'Switch', height: '36×20px track', summary: '即时生效的桌面二元开关，支持键盘焦点环。' },
  { id: 'components/segmented', name: 'SegmentedControl', height: '32px', summary: '同级 2–4 个互斥视图或过滤切换。' },
  { id: 'components/tooltip', name: 'Tooltip', height: '8px radius', summary: '悬停或聚焦触发的紧凑文字提示。' },
  { id: 'components/dialog', name: 'Dialog', height: '16px radius', summary: '高风险授权与确认对话框，带 ESC 关闭与焦点锁定。' },
  { id: 'components/empty', name: 'EmptyState', height: '44px icon well', summary: '列表为空或未启动状态的标准空态引导。' },
] as const;

const BUTTON_VARIANTS = ['primary', 'secondary', 'ghost', 'danger'] as const;
const RUNTIME_OPTIONS = [
  { value: 'local', label: 'Local Container' },
  { value: 'wsl', label: 'WSL2 DirectX 12' },
  { value: 'docker', label: 'Docker Desktop' },
  { value: 'cloud', label: 'Cloud Preview', disabled: true },
];

export function AllComponentsPage({ onNavigate }: { onNavigate: (id: string) => void }) {
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Components</h1>
        <p>Hi0 官方收编的 12 个基础 UI 原语。业务页面统一从 src/ui 导入，严禁直接引用内部路径或手写平行控件。</p>
      </header>

      <section className="ds-section">
        <div className="ds-dir-grid">
          {COMPONENT_LIST.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ds-dir-card"
              onClick={() => onNavigate(item.id)}
            >
              <div className="ds-dir-card__top">
                <strong>{item.name}</strong>
                <code>{item.height}</code>
              </div>
              <span>{item.summary}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function ButtonPage() {
  const [loading, setLoading] = useState(false);

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Button</h1>
        <p>标准动作按钮，提供四种视觉层级与三档桌面高度（28 / 32 / 36px）。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Variants &amp; Sizes</h2>
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => {
              setLoading(true);
              window.setTimeout(() => setLoading(false), 1100);
            }}
          >
            Trigger Loading
          </Button>
        </div>

        <div className="ds-stage">
          <div className="ds-matrix">
            <div className="ds-matrix__row ds-matrix__head">
              <span className="ds-matrix__label">Size / State</span>
              {BUTTON_VARIANTS.map((v) => (
                <span key={v} className="ds-matrix__label">{v}</span>
              ))}
            </div>
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <div key={sz} className="ds-matrix__row">
                <span className="ds-matrix__label">
                  {sz} · {sz === 'sm' ? '28px' : sz === 'md' ? '32px' : '36px'}
                </span>
                {BUTTON_VARIANTS.map((v) => (
                  <div key={v}>
                    <Button variant={v} size={sz}>
                      {v === 'primary' ? 'Save' : v === 'secondary' ? 'Cancel' : v === 'ghost' ? 'More' : 'Delete'}
                    </Button>
                  </div>
                ))}
              </div>
            ))}
            <div className="ds-matrix__row">
              <span className="ds-matrix__label">disabled</span>
              {BUTTON_VARIANTS.map((v) => (
                <div key={v}>
                  <Button variant={v} size="md" disabled>Disabled</Button>
                </div>
              ))}
            </div>
            <div className="ds-matrix__row">
              <span className="ds-matrix__label">loading</span>
              {BUTTON_VARIANTS.map((v) => (
                <div key={v}>
                  <Button variant={v} size="md" loading>Saving</Button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock
          code={`import { Button } from '../ui';\n\n<Button variant="primary" size="md">Save</Button>\n<Button variant="secondary" size="sm">Cancel</Button>\n<Button variant="danger" loading={submitting}>Delete</Button>`}
        />
      </section>
    </div>
  );
}

export function BadgePage() {
  const tones = ['neutral', 'info', 'success', 'warning', 'danger'] as const;
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Badge</h1>
        <p>用于状态标记与轻量元信息，禁止作为可点击按钮使用。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Tones &amp; Sizes</h2>
          <span className="ds-section__meta">sm 20px · md 22px</span>
        </div>
        <div className="ds-stage">
          <div className="ds-row">
            {tones.map((t) => (
              <Badge key={`md-${t}`} tone={t} size="md">{t}</Badge>
            ))}
          </div>
          <div className="ds-row">
            {tones.map((t) => (
              <Badge
                key={`sm-${t}`}
                tone={t}
                size="sm"
                icon={
                  t === 'success' ? <Check size={11} aria-hidden="true" /> :
                  t === 'danger' ? <ShieldAlert size={11} aria-hidden="true" /> :
                  t === 'info' ? <Info size={11} aria-hidden="true" /> : undefined
                }
              >
                {t}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Badge } from '../ui';\n\n<Badge tone="success">Online</Badge>\n<Badge tone="warning" size="sm">Locked</Badge>`} />
      </section>
    </div>
  );
}

export function AlertPage() {
  const [open, setOpen] = useState(true);
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Alert</h1>
        <p>内联状态与权限提醒，采用 12px 面板圆角与柔和语义底色。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Tones</h2>
          {!open ? (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Reset Dismissible</Button>
          ) : null}
        </div>
        <div className="ds-stage">
          <div className="ds-grid-2">
            <Alert tone="info" title="Theme Sync Active">
              宿主机与容器内 GTK4、Foot PTY 与 WebApp SDK 自动保持一致。
            </Alert>
            <Alert tone="success" title="MCP Connected">
              本地运行时通道已就绪，延迟 1.4ms。
            </Alert>
            <Alert tone="warning" title="Safety Lock" open={open} onDismiss={() => setOpen(false)}>
              检测到登录或支付页面，已暂停 Agent 写入，需人工确认交回。
            </Alert>
            <Alert tone="danger" title="Runtime Unavailable">
              隔离容器未响应，请检查引擎状态后重试。
            </Alert>
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Alert } from '../ui';\n\n<Alert tone="warning" title="Safety Lock" onDismiss={onClose}>\n  Agent input is paused until you confirm handback.\n</Alert>`} />
      </section>
    </div>
  );
}

export function InputPage() {
  const [name, setName] = useState('hi0-workspace');

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Input</h1>
        <p>32px 桌面单行输入框，提供焦点柔和外环、错误边框与禁用态。</p>
      </header>

      <section className="ds-section">
        <h2>States</h2>
        <div className="ds-stage">
          <div className="ds-grid-3">
            <Input
              label="Space Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              description="本地隔离工作区名称"
            />
            <Input
              label="Error State"
              defaultValue="invalid/path"
              error="名称不能包含斜杠"
            />
            <Input
              label="Disabled"
              defaultValue="read-only"
              disabled
            />
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Input } from '../ui';\n\n<Input label="Space Name" value={name} onChange={onChange} description="Workspace ID" />`} />
      </section>
    </div>
  );
}

export function TextareaPage() {
  const [notes, setNotes] = useState('Wayland 120 FPS · Isolated Container');

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Textarea</h1>
        <p>多行文本输入域（最小高度 88px，8px 圆角），与 Input 共用边框与校验规范。</p>
      </header>

      <section className="ds-section">
        <h2>States</h2>
        <div className="ds-stage">
          <div className="ds-grid-2">
            <Textarea
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Textarea
              label="Validation Error"
              defaultValue=""
              placeholder="必填项…"
              error="请填写至少 8 个字符"
            />
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Textarea } from '../ui';\n\n<Textarea label="Notes" value={notes} onChange={onChange} error={error} />`} />
      </section>
    </div>
  );
}

export function PasswordPage() {
  const [val, setVal] = useState('hi0-sk-demo-2026');
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>PasswordField</h1>
        <p>敏感凭证与密钥输入框，高度严格锁定 32px，内嵌 24×24px 显隐切换按钮。</p>
      </header>

      <section className="ds-section">
        <h2>Interactive Preview</h2>
        <div className="ds-stage">
          <div className="ds-grid-2">
            <PasswordField
              label="API Key"
              value={val}
              onChange={(e) => setVal(e.target.value)}
              description="仅加密存储在本地钥匙串"
            />
            <PasswordField
              label="Disabled Secret"
              defaultValue="locked-token"
              disabled
            />
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { PasswordField } from '../ui';\n\n<PasswordField label="API Key" value={secret} onChange={onChange} />`} />
      </section>
    </div>
  );
}

export function SelectPage() {
  const [runtime, setRuntime] = useState('local');
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Select</h1>
        <p>基于 Radix Select 的桌面下拉选择器：32px 触发器、12px 浮层面板与 28px 菜单项。</p>
      </header>

      <section className="ds-section">
        <h2>Interactive Preview</h2>
        <div className="ds-stage">
          <div className="ds-grid-2">
            <Select
              label="Runtime Driver"
              value={runtime}
              onValueChange={setRuntime}
              options={RUNTIME_OPTIONS}
              description="支持键盘方向键与禁用项"
            />
            <Select
              label="Disabled Select"
              defaultValue="local"
              disabled
              options={RUNTIME_OPTIONS}
            />
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Select } from '../ui';\n\n<Select label="Runtime Driver" value={runtime} onValueChange={setRuntime} options={options} />`} />
      </section>
    </div>
  );
}

export function SwitchPage() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Switch</h1>
        <p>即时生效的二元设置开关，桌面轨道尺寸 36×20px，滑块 16px。</p>
      </header>

      <section className="ds-section">
        <h2>States</h2>
        <div className="ds-stage">
          <div className="ds-row" style={{ gap: 24 }}>
            <Switch checked={a} onCheckedChange={setA} label="Sync container theme" />
            <Switch checked={b} onCheckedChange={setB} label="Auto handback" />
            <Switch checked disabled label="Disabled on" />
            <Switch checked={false} disabled label="Disabled off" />
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Switch } from '../ui';\n\n<Switch checked={enabled} onCheckedChange={setEnabled} label="Sync container theme" />`} />
      </section>
    </div>
  );
}

export function SegmentedPage() {
  const [tab, setTab] = useState('all');
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>SegmentedControl</h1>
        <p>用于 2–4 个同级互斥视图切换，外框 32px，与 Button / Input 基线完全齐平。</p>
      </header>

      <section className="ds-section">
        <h2>Interactive Preview</h2>
        <div className="ds-stage ds-stage--center">
          <SegmentedControl
            label="Filter"
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'all', label: 'All' },
              { value: 'apps', label: 'Apps' },
              { value: 'agents', label: 'Agents' },
            ]}
          />
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { SegmentedControl } from '../ui';\n\n<SegmentedControl value={tab} onValueChange={setTab} options={options} />`} />
      </section>
    </div>
  );
}

export function TooltipPage() {
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Tooltip</h1>
        <p>用于纯图标按钮或紧凑控件的简短提示（8px 圆角浮层），不承载长文本或交互操作。</p>
      </header>

      <section className="ds-section">
        <h2>Placement</h2>
        <div className="ds-stage">
          <div className="ds-row">
            <Tooltip content="Top tooltip" side="top">
              <Button variant="secondary">Hover Top</Button>
            </Tooltip>
            <Tooltip content="Bottom tooltip" side="bottom">
              <Button variant="secondary">Hover Bottom</Button>
            </Tooltip>
            <Tooltip content="Right tooltip" side="right">
              <Button variant="secondary">Hover Right</Button>
            </Tooltip>
          </div>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Tooltip, Button } from '../ui';\n\n<Tooltip content="Toggle sidebar" side="bottom">\n  <Button variant="ghost">Menu</Button>\n</Tooltip>`} />
      </section>
    </div>
  );
}

export function DialogPage() {
  const [open, setOpen] = useState(false);
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Dialog</h1>
        <p>仅用于需要阻断确认的授权或不可逆操作（16px 弹窗圆角 + 28px 关闭键）；可页内展开的流程禁止滥用弹窗。</p>
      </header>

      <section className="ds-section">
        <h2>Interactive Preview</h2>
        <div className="ds-stage ds-stage--center">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="primary">Open Confirmation Dialog</Button>
            </DialogTrigger>
            <DialogContent
              title="Grant Folder Access"
              description="仅允许当前隔离容器以只读方式挂载选定目录。"
            >
              <div className="ds-dialog-body">
                <Alert tone="info" title="Scoped Permission">
                  不会访问宿主机其他目录或钥匙串数据。
                </Alert>
                <div className="ds-dialog-actions">
                  <DialogClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </DialogClose>
                  <Button variant="primary" onClick={() => setOpen(false)}>
                    Confirm
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { Dialog, DialogTrigger, DialogContent, DialogClose, Button } from '../ui';\n\n<Dialog open={open} onOpenChange={setOpen}>\n  <DialogTrigger asChild><Button>Open</Button></DialogTrigger>\n  <DialogContent title="Confirm" description="...">...</DialogContent>\n</Dialog>`} />
      </section>
    </div>
  );
}

export function EmptyStatePage() {
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>EmptyState</h1>
        <p>空列表或未初始化状态的标准占位引导，含 44px 图标底座与明确主动作。</p>
      </header>

      <section className="ds-section">
        <h2>Preview</h2>
        <div className="ds-stage ds-stage--card">
          <EmptyState
            icon={<FolderOpen size={20} strokeWidth={1.75} aria-hidden="true" />}
            title="No running apps"
            description="打开终端、浏览器或内置 Web App 后即可在此查看窗口。"
            action={
              <>
                <Button size="sm" variant="primary">Open Terminal</Button>
                <Button size="sm" variant="secondary">Browse Apps</Button>
              </>
            }
          />
        </div>
      </section>

      <section className="ds-section">
        <h2>Usage</h2>
        <CodeBlock code={`import { EmptyState, Button } from '../ui';\n\n<EmptyState title="No running apps" description="..." action={<Button size="sm" variant="primary">Open</Button>} />`} />
      </section>
    </div>
  );
}
