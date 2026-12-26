import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Navigate, Route, RouterProvider, createBrowserRouter, createRoutesFromElements, useParams } from "react-router";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@xyflow/react/dist/base.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./styles/home.css";
import "./styles/editor.css";
import "./styles/panel.css";
import "./styles/login.css";
import "./styles/studio.css";
import "./styles/content.css";
import "./styles/reels.css";
import "./styles/mobile.css";
import { applyTheme } from "./lib/theme.js";
import { TipProvider } from "./ui/controls.jsx";
import { FeedbackProvider } from "./ui/overlays.jsx";
import Workflows from "./pages/Workflows.jsx";
import Tools from "./pages/Tools.jsx";
import ToolRun from "./pages/ToolRun.jsx";
import Content from "./pages/Content.jsx";
import Variables from "./pages/Variables.jsx";
import ReelToPost from "./pages/ReelToPost.jsx";
import PostEditor from "./pages/PostEditor.jsx";
import Categories from "./pages/Categories.jsx";
import CategoryEditor from "./pages/CategoryEditor.jsx";
import Editor from "./pages/Editor.jsx";
import Visits from "./pages/Visits.jsx";
import Settings from "./pages/Settings.jsx";
import ProPlans from "./pages/ProPlans.jsx";
import Workspaces from "./pages/Workspaces.jsx";
import Users from "./pages/Users.jsx";
import Shorts from "./pages/Shorts.jsx";
import ShortEditor from "./pages/ShortEditor.jsx";
import TeraboxVideos from "./pages/TeraboxVideos.jsx";
import TeraboxVideoEditor from "./pages/TeraboxVideoEditor.jsx";
import Apps from "./pages/Apps.jsx";
import Blog from "./pages/Blog.jsx";
import BlogEditor from "./pages/BlogEditor.jsx";
import { AuthGate } from "./pages/Login.jsx";
import StudioShell from "./layout/StudioShell.jsx";

function LegacyEditorRedirect() {
  const { id } = useParams();
  return <Navigate to={`/workflows/${id}`} replace />;
}

// A data router, so editors can block navigation (including the browser's Back button) while there are unsaved changes.
const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route element={<StudioShell />}>
        <Route path="/reels" element={<ReelToPost />} />
        <Route path="/content" element={<Content />} />
        <Route path="/content/new" element={<PostEditor key="new" />} />
        <Route path="/content/:tag" element={<PostEditor />} />
        <Route path="/shorts" element={<Shorts />} />
        <Route path="/shorts/new" element={<ShortEditor key="new" />} />
        <Route path="/shorts/:id" element={<ShortEditor />} />
        <Route path="/terabox-videos" element={<TeraboxVideos />} />
        <Route path="/terabox-videos/:id" element={<TeraboxVideoEditor />} />
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/new" element={<BlogEditor key="new" />} />
        <Route path="/blog/:id" element={<BlogEditor />} />
        <Route path="/categories" element={<Categories />} />
        <Route path="/categories/new" element={<CategoryEditor key="new" />} />
        <Route path="/categories/:id" element={<CategoryEditor />} />
        <Route path="/users" element={<Users />} />
        <Route path="/visits" element={<Visits />} />
        <Route path="/workflows" element={<Workflows />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/tools/:id" element={<ToolRun />} />
        <Route path="/variables" element={<Variables />} />
        <Route path="/workspaces" element={<Workspaces />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/pro-plans" element={<ProPlans />} />
        <Route path="/settings/apps" element={<Apps />} />
      </Route>
      <Route path="/workflows/:id" element={<Editor />} />
      <Route path="/w/:id" element={<LegacyEditorRedirect />} />
      <Route path="*" element={<Navigate to="/content" replace />} />
    </>
  )
);

applyTheme();

// Phones that installed the old offline worker drop it, so they always load the latest build.
navigator.serviceWorker?.getRegistrations().then((registrations) => registrations.forEach((registration) => registration.unregister()));

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <TipProvider>
      <FeedbackProvider>
        <AuthGate>
          <RouterProvider router={router} />
        </AuthGate>
      </FeedbackProvider>
    </TipProvider>
  </StrictMode>
);
