import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Download, Ellipsis, PencilLine, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { categoryPath, formatCount } from "../lib/content.js";
import { Button, TextInput } from "../ui/controls.jsx";
import { Menu, useFeedback } from "../ui/overlays.jsx";
import { AccessPill, CategoryAvatar, SetupNotice, isSetupError } from "../ui/site.jsx";
import CsvExportDialog from "../ui/CsvExportDialog.jsx";
import { CATEGORY_COLUMNS } from "../lib/exportColumns.js";
import { HeaderActions, HeaderPlus, usePageHeader } from "../layout/headerBack.jsx";
import { usePhone } from "../lib/useMediaQuery.js";
import { useUrlFilters } from "../lib/urlFilters.js";

const EXPORT = { file: "categories", noun: ["category", "categories"], columns: CATEGORY_COLUMNS };

export default function Categories() {
  const navigate = useNavigate();
  const { confirm, toast } = useFeedback();
  const [params, setFilter] = useUrlFilters();
  const rawQuery = params.get("q") || "";
  const query = rawQuery.trim().toLowerCase();
  const setQuery = (value) => setFilter("q", value, { replace: true });
  const phone = usePhone();
  usePageHeader({ title: "Categories", back: { to: "/settings" } });
  const [categories, setCategories] = useState(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    api("/api/categories")
      .then(setCategories)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));
  }, []);

  const visible = useMemo(() => (categories || []).filter((c) => !query || c.name.toLowerCase().includes(query)), [categories, query]);

  const remove = async (category) => {
    const ok = await confirm({
      title: `Delete ${category.name}`,
      description: category.postCount
        ? `Its ${category.postCount} post${category.postCount === 1 ? "" : "s"} stay live, just uncategorised.`
        : "No posts are in this category.",
      confirmLabel: "Delete category",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/categories/${category.id}`, { method: "DELETE" });
      setCategories((list) => list.filter((c) => c.id !== category.id));
      toast(`Deleted ${category.name}`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="home">
      <div className="home-head">
        <div>
          <h1 className="page-title">Categories</h1>
        </div>
        {!setupNeeded &&
          (phone ? (
            <HeaderActions>
              <Menu
                trigger={<HeaderPlus label="Add" />}
                items={[
                  { label: "New category", icon: Plus, onSelect: () => navigate("/categories/new") },
                  categories?.length > 0 && { label: "Export CSV", icon: Download, onSelect: () => setExportOpen(true) },
                ]}
              />
            </HeaderActions>
          ) : (
            <div className="home-head-actions">
              <Button icon={Download} disabled={!categories?.length} onClick={() => setExportOpen(true)}>
                Export CSV
              </Button>
              <Button variant="primary" icon={Plus} onClick={() => navigate("/categories/new")}>
                New category
              </Button>
            </div>
          ))}
      </div>

      <div className="content-toolbar">
        <TextInput
          type="search"
          icon={Search}
          className="toolbar-search"
          placeholder="Search categories"
          aria-label="Search categories"
          value={rawQuery}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {setupNeeded ? (
        <SetupNotice />
      ) : categories === null ? (
        <div className="cat-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cat-row post-skeleton" />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div className="empty-state">
          <h2>No categories yet</h2>
          <p>A category groups posts, like a model for videos or an author for books, with an optional picture</p>
          <Button variant="primary" icon={Plus} onClick={() => navigate("/categories/new")}>
            New category
          </Button>
        </div>
      ) : (
        <div className="cat-list">
          <div className="cat-row cat-head">
            <span>Category</span>
            <span>Posts</span>
            <span />
          </div>
          {visible.map((category) => {
            const open = () => navigate(categoryPath(category.id));
            return (
              <div key={category.id} className="cat-row" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => e.key === "Enter" && open()}>
                <span className="cat-name">
                  <CategoryAvatar name={category.name} src={category.avatarSmall || category.avatar} />
                  <span>{category.name}</span>
                  {category.isPro && <AccessPill pro>Pro</AccessPill>}
                </span>
                <span className="mono">{formatCount(category.postCount)}</span>
                <span onClick={(e) => e.stopPropagation()}>
                  <Menu
                    trigger={<Button variant="ghost" size="sm" icon={Ellipsis} aria-label="Category actions" />}
                    items={[
                      { label: "Edit", icon: PencilLine, onSelect: open },
                      "separator",
                      { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove(category) },
                    ]}
                  />
                </span>
              </div>
            );
          })}
          {visible.length === 0 && <div className="wf-none">Nothing matches “{params.get("q")}”</div>}
        </div>
      )}

      <CsvExportDialog config={EXPORT} open={exportOpen} onOpenChange={setExportOpen} rows={{ shown: visible, all: categories || [] }} />
    </div>
  );
}
