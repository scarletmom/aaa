import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router";
import { DropdownMenu } from "radix-ui";
import { ArrowLeft, Check, ChevronsUpDown, Clapperboard, Layers, LogOut, Menu as MenuIcon, Plus, Search, SquarePlay, Tags, Workflow, X } from "lucide-react";
import { api, signOut } from "../lib/api.js";
import { switchWorkspace, workspaceId } from "../lib/workspace.js";
import { useSite } from "../lib/site.js";
import { usePhone } from "../lib/useMediaQuery.js";
import { createWorkflow, workflowPath } from "../lib/workflow.js";
import { Button, Tip } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { GROUPS, NAV, groupFor, sectionFor, sectionsOf } from "./nav.js";
import { PageHeaderProvider } from "./headerBack.jsx";

const COLLAPSED_KEY = "studio:sidebar-collapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function SiteAvatar({ name, size }) {
  return (
    <span className={`site-avatar site-avatar-${size}`} aria-hidden="true">
      {(name || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

function Logo() {
  return (
    <Link to="/" className="studio-logo" aria-label="Studio home">
      <svg width="24" height="24" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="5" cy="10" r="3" fill="var(--text)" />
        <path d="M8 10h4" stroke="var(--text)" strokeWidth="1.5" />
        <circle cx="15" cy="10" r="3" fill="var(--accent)" />
      </svg>
      <span>Studio</span>
    </Link>
  );
}

function HeaderBack({ back }) {
  const navigate = useNavigate();
  const goBack = () => (back.onClick ? back.onClick() : navigate(back.to));
  return (
    <button type="button" className="header-back" onClick={goBack} disabled={back.disabled}>
      <ArrowLeft size={22} strokeWidth={1.75} />
      Back
    </button>
  );
}

// Phone header for a page that names itself: Back (or the logo), the page title centred, the page's own actions.
function PageHeader({ page, actionsRef }) {
  return (
    <>
      <div className="page-header-start">{page.back && <HeaderBack back={page.back} />}</div>
      <h1 className="page-header-title">{page.title}</h1>
      <div className="page-header-end" ref={actionsRef} />
    </>
  );
}

function HeaderSearch() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const section = sectionFor(pathname);
  const query = pathname === section.to ? params.get("q") || "" : "";
  if (!section.search) return null;

  // Searching from a details page jumps back to that section's list.
  const update = (value) => {
    if (pathname === section.to)
      setParams(
        // Keeps the list's other filters; a new search starts again at page 1.
        (current) => {
          const updated = new URLSearchParams(current);
          if (value) updated.set("q", value);
          else updated.delete("q");
          updated.delete("page");
          return updated;
        },
        { replace: true }
      );
    else navigate(value ? `${section.to}?q=${encodeURIComponent(value)}` : section.to);
  };

  return (
    <form className="studio-search" role="search" onSubmit={(e) => e.preventDefault()}>
      <Search size={18} strokeWidth={1.5} />
      <input type="search" placeholder={section.search} aria-label={section.search} value={query} onChange={(e) => update(e.target.value)} />
      {query && (
        <button type="button" className="studio-search-clear" aria-label="Clear search" onClick={() => update("")}>
          <X size={16} strokeWidth={1.75} />
        </button>
      )}
    </form>
  );
}

function AccountMenu({ site }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="account-trigger" aria-label="Account">
          <SiteAvatar name={site} size="sm" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu account-menu" align="end" sideOffset={8}>
          <DropdownMenu.Label className="account-head">
            <SiteAvatar name={site} size="md" />
            <span>
              <span className="account-name">{site}</span>
              <span className="account-role">Admin</span>
            </span>
          </DropdownMenu.Label>
          <DropdownMenu.Separator className="menu-separator" />
          <DropdownMenu.Item className="menu-item" onSelect={signOut}>
            <LogOut size={16} strokeWidth={1.5} className="menu-icon" />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// Which project this tab works in; switching reloads the page in the other workspace.
function WorkspaceSwitcher({ site }) {
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const current = workspaceId();

  const load = (open) => {
    if (open)
      api("/api/workspaces")
        .then((data) => setList(data.workspaces))
        .catch(() => setList([]));
  };

  return (
    <DropdownMenu.Root onOpenChange={load}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="ws-switcher" aria-label={`Workspace: ${site}`}>
          <span className="ws-switcher-name">{site}</span>
          <ChevronsUpDown size={14} strokeWidth={1.75} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu ws-menu" align="start" sideOffset={8}>
          <DropdownMenu.Label className="ws-menu-label">Workspaces</DropdownMenu.Label>
          {list === null && <div className="ws-menu-loading">Loading…</div>}
          {list?.map((workspace) => (
            <DropdownMenu.Item
              key={workspace.id}
              className="menu-item"
              disabled={Boolean(workspace.error)}
              onSelect={() => workspace.id !== current && switchWorkspace(workspace.id)}
            >
              <SiteAvatar name={workspace.name} size="xs" />
              <span className="ws-menu-name">{workspace.name}</span>
              {workspace.id === current && <Check size={16} strokeWidth={2} className="ws-menu-check" />}
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="menu-separator" />
          <DropdownMenu.Item className="menu-item" onSelect={() => navigate("/workspaces?new=1")}>
            <Plus size={16} strokeWidth={1.5} className="menu-icon" />
            New workspace
          </DropdownMenu.Item>
          <DropdownMenu.Item className="menu-item" onSelect={() => navigate("/workspaces")}>
            <Layers size={16} strokeWidth={1.5} className="menu-icon" />
            Manage workspaces
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// Kept outside the component so a tab still remembers its page after a trip to the full-screen workflow editor.
const lastByGroup = {};

// Each tab reopens where it was left; tapping the tab you are on goes back to its first list.
function TabBar() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const current = groupFor(pathname);

  useEffect(() => {
    lastByGroup[current.key] = pathname + search;
  }, [current, pathname, search]);

  const open = (group) => {
    if (group === current) {
      const home = group.sections[0];
      if (pathname + search !== home) navigate(home);
      return;
    }
    navigate(lastByGroup[group.key] || group.sections[0]);
  };

  return (
    <nav className="tabbar" aria-label="Studio navigation">
      {GROUPS.map((group) => {
        const Icon = group.icon;
        const active = group === current;
        return (
          <button key={group.key} type="button" className="tabbar-item" aria-current={active ? "page" : undefined} onClick={() => open(group)}>
            <span className="tabbar-icon">
              <Icon size={22} strokeWidth={active ? 2 : 1.5} />
            </span>
            <span className="tabbar-label">{group.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

// Only on a group's list pages: a details page has its own way back.
function SectionToggle() {
  const { pathname } = useLocation();
  const group = groupFor(pathname);
  if (group.sections.length < 2 || !group.sections.includes(pathname)) return null;
  return (
    <nav className="section-toggle" aria-label={group.label}>
      {sectionsOf(group).map(({ to, label, tab, icon: Icon }) => (
        <NavLink key={to} to={to} className="section-toggle-item" aria-label={tab || label} title={tab || label} replace>
          <Icon size={20} strokeWidth={1.75} />
        </NavLink>
      ))}
    </nav>
  );
}

export default function StudioShell() {
  const { name: site } = useSite();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { toast } = useFeedback();
  const isPhone = usePhone();
  // On phones these tabs' headers are just the logo and their section switch; their lists have their own search.
  const bareHeader = isPhone && ["content", "users", "workflows"].includes(groupFor(pathname).key);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // A page's title and Back for the phone header, and where its header actions render.
  const [page, setPage] = useState(null);
  const [actionsSlot, setActionsSlot] = useState(null);
  const pageHeader = useMemo(() => ({ setPage, actionsSlot }), [actionsSlot]);

  const toggleSidebar = () =>
    setCollapsed((value) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, value ? "0" : "1");
      } catch {}
      return !value;
    });

  const newWorkflow = async () => {
    try {
      const created = await createWorkflow();
      navigate(workflowPath(created.id), { state: { rename: true } });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const mode = isPhone ? "phone" : collapsed ? "mini" : "full";

  return (
    <div className="studio" data-sidebar={mode}>
      <header className={`studio-header${isPhone && page ? " has-page" : ""}`}>
        {isPhone && page ? (
          <PageHeader page={page} actionsRef={setActionsSlot} />
        ) : (
          <>
            {!isPhone && (
              <Tip label={mode === "full" ? "Collapse menu" : "Expand menu"}>
                <button type="button" className="icon-btn" aria-label="Toggle menu" aria-expanded={mode === "full"} onClick={toggleSidebar}>
                  <MenuIcon size={20} strokeWidth={1.5} />
                </button>
              </Tip>
            )}
            <Logo />
            {!isPhone && <WorkspaceSwitcher site={site} />}
            <div className="studio-header-center">{!bareHeader && <HeaderSearch />}</div>
            {bareHeader && <div className="page-header-end" ref={setActionsSlot} />}
            {isPhone && <SectionToggle />}
            {!bareHeader && (
              <>
                <Menu
                  trigger={
                    <Button className="create-btn" icon={Plus} aria-label="Create">
                      Create
                    </Button>
                  }
                  items={[
                    { label: "New post", icon: SquarePlay, onSelect: () => navigate("/content/new") },
                    { label: "Post from reel", icon: Clapperboard, onSelect: () => navigate("/reels") },
                    { label: "New category", icon: Tags, onSelect: () => navigate("/categories/new") },
                    "separator",
                    { label: "New workflow", icon: Workflow, onSelect: newWorkflow },
                  ]}
                />
                <AccountMenu site={site} />
              </>
            )}
          </>
        )}
      </header>

      {!isPhone && (
        <aside className="studio-sidebar" aria-label="Studio navigation">
          <nav className="studio-nav">
            {NAV.filter((item) => item.sidebar !== false).map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} className="nav-item" title={mode === "mini" ? label : undefined}>
                <Icon size={20} strokeWidth={1.5} className="nav-icon" />
                <span className="nav-label">{label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>
      )}

      <main className="studio-main">
        <PageHeaderProvider value={pageHeader}>
          <Outlet />
        </PageHeaderProvider>
      </main>

      {isPhone && <TabBar />}
    </div>
  );
}
