import { Link } from "react-router";
import { Check, ChevronRight, Crown, KeyRound, Layers, Monitor, Moon, Server, Sun, Tags } from "lucide-react";
import { signOut } from "../lib/api.js";
import { useSite } from "../lib/site.js";
import { THEME_OPTIONS, useThemePref } from "../lib/theme.js";
import { useFeedback } from "../ui/overlays.jsx";
import { usePageHeader } from "../layout/headerBack.jsx";
import { SiteAvatar } from "../layout/StudioShell.jsx";

const THEME_ICONS = { system: Monitor, light: Sun, dark: Moon };

function Group({ title, children }) {
  return (
    <section className="settings-group">
      {title && <h2 className="settings-group-title">{title}</h2>}
      <div className="settings-card">{children}</div>
    </section>
  );
}

function RowIcon({ icon: Icon, tone }) {
  return (
    <span className={`settings-icon tone-${tone}`}>
      <Icon size={17} strokeWidth={2} />
    </span>
  );
}

export default function Settings() {
  const { name: site } = useSite();
  const { confirm } = useFeedback();
  const [theme, setTheme] = useThemePref();
  usePageHeader({ title: "Settings" });

  const askSignOut = async () => {
    const ok = await confirm({ title: "Sign out?", description: "You'll need the admin password to get back in.", confirmLabel: "Sign out", danger: true });
    if (ok) signOut();
  };

  return (
    <div className="home settings">
      <div className="home-head">
        <h1 className="page-title">Settings</h1>
      </div>

      <div className="settings-card settings-account">
        <SiteAvatar name={site} size="lg" />
        <span className="settings-account-text">
          <span className="settings-account-name">{site}</span>
          <span className="settings-account-role">Admin</span>
        </span>
      </div>

      <Group title="Appearance">
        {THEME_OPTIONS.map(({ value, label }) => (
          <button key={value} type="button" className="settings-row" aria-pressed={theme === value} onClick={() => setTheme(value)}>
            <RowIcon icon={THEME_ICONS[value]} tone={value} />
            <span className="settings-label">{label}</span>
            {theme === value && <Check size={18} strokeWidth={2.25} className="settings-check" />}
          </button>
        ))}
      </Group>

      <Group title="Pro">
        <Link to="/settings/pro-plans" className="settings-row">
          <RowIcon icon={Crown} tone="light" />
          <span className="settings-label">Plans and prices</span>
          <ChevronRight size={18} strokeWidth={2} className="settings-chevron" />
        </Link>
      </Group>

      <Group title="Manage">
        <Link to="/workspaces" className="settings-row">
          <RowIcon icon={Layers} tone="green" />
          <span className="settings-label">Workspaces</span>
          <ChevronRight size={18} strokeWidth={2} className="settings-chevron" />
        </Link>
        <Link to="/settings/apps" className="settings-row">
          <RowIcon icon={Server} tone="blue" />
          <span className="settings-label">Apps</span>
          <ChevronRight size={18} strokeWidth={2} className="settings-chevron" />
        </Link>
        <Link to="/categories" className="settings-row">
          <RowIcon icon={Tags} tone="orange" />
          <span className="settings-label">Categories</span>
          <ChevronRight size={18} strokeWidth={2} className="settings-chevron" />
        </Link>
        <Link to="/variables" className="settings-row">
          <RowIcon icon={KeyRound} tone="blue" />
          <span className="settings-label">Variables</span>
          <ChevronRight size={18} strokeWidth={2} className="settings-chevron" />
        </Link>
      </Group>

      <Group>
        <button type="button" className="settings-row settings-signout" onClick={askSignOut}>
          Sign out
        </button>
      </Group>
    </div>
  );
}
