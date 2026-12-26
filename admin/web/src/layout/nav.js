import { Clapperboard, CloudDownload, Globe, KeyRound, Layers, Newspaper, Settings, Smartphone, SquarePlay, Tags, Users, Workflow, Wrench } from "lucide-react";

// Sidebar sections. Add an entry here, a matching route in main.jsx, and put it in a GROUPS entry for the phone tab bar.
// `tab` is the shorter name the section gets in its group's tab strip on phones. `sidebar: false` keeps a section
// out of the sidebar; it's opened from Settings instead.
export const NAV = [
  { to: "/content", label: "Content", tab: "Videos", icon: SquarePlay, search: "Search title, category or Real URL" },
  { to: "/shorts", label: "Shorts", icon: Smartphone, search: "Search title or category" },
  { to: "/terabox-videos", label: "Terabox videos", tab: "Terabox", icon: CloudDownload, search: "Search title or key" },
  { to: "/blog", label: "Blog", icon: Newspaper, search: "Search title or category" },
  { to: "/reels", label: "Reel to post", icon: Clapperboard },
  { to: "/categories", label: "Categories", icon: Tags, search: "Search categories", sidebar: false },
  { to: "/users", label: "Users", tab: "Members", icon: Users, search: "Search name or account number" },
  { to: "/visits", label: "Visits", icon: Globe, search: "Search member, IP, city, country, ISP or page" },
  { to: "/workflows", label: "Workflows", icon: Workflow, search: "Search workflows" },
  { to: "/tools", label: "Tools", icon: Wrench, search: "Search tools" },
  { to: "/variables", label: "Variables", icon: KeyRound, search: "Search variables", sidebar: false },
  { to: "/workspaces", label: "Workspaces", icon: Layers, sidebar: false },
  { to: "/settings", label: "Settings", icon: Settings },
];

// The phone's bottom tab bar: each group lists its sections, the first one being where its tab opens.
// `also` are pages reached from inside the group that keep its tab lit, without a place in its section switch.
export const GROUPS = [
  { key: "content", label: "Content", icon: SquarePlay, sections: ["/content", "/shorts", "/terabox-videos", "/blog"] },
  { key: "reels", label: "Reel to post", icon: Clapperboard, sections: ["/reels"] },
  { key: "users", label: "Users", icon: Users, sections: ["/users", "/visits"] },
  { key: "workflows", label: "Workflow", icon: Workflow, sections: ["/workflows"] },
  { key: "tools", label: "Tools", icon: Wrench, sections: ["/tools"] },
  { key: "settings", label: "Settings", icon: Settings, sections: ["/settings"], also: ["/categories", "/variables", "/workspaces"] },
];

const inSection = (pathname, to) => pathname === to || pathname.startsWith(`${to}/`);

export const sectionFor = (pathname) => NAV.find((item) => inSection(pathname, item.to)) || NAV[0];

export const groupFor = (pathname) =>
  GROUPS.find((group) => [...group.sections, ...(group.also || [])].some((to) => inSection(pathname, to))) || GROUPS[0];

export const sectionsOf = (group) => group.sections.map((to) => NAV.find((item) => item.to === to));
