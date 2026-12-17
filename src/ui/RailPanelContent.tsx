import { lazy } from "react";
import type { PanelId } from "../panels/panels";

const QualityPanel = lazy(() => import("./panels/QualityPanel").then((m) => ({ default: m.QualityPanel })));
const ResourcesPanel = lazy(() => import("./panels/ResourcesPanel").then((m) => ({ default: m.ResourcesPanel })));
const LookaheadPanel = lazy(() => import("./panels/LookaheadPanel").then((m) => ({ default: m.LookaheadPanel })));
const CostPanel = lazy(() => import("./panels/CostPanel").then((m) => ({ default: m.CostPanel })));
const ScenariosPanel = lazy(() => import("./panels/ScenariosPanel").then((m) => ({ default: m.ScenariosPanel })));
const RecoveryPanel = lazy(() => import("./panels/RecoveryPanel").then((m) => ({ default: m.RecoveryPanel })));
const BaselinesPanel = lazy(() => import("./panels/BaselinesPanel").then((m) => ({ default: m.BaselinesPanel })));
const ViewsPanel = lazy(() => import("./panels/ViewsPanel").then((m) => ({ default: m.ViewsPanel })));
const ReportsPanel = lazy(() => import("./panels/ReportsPanel").then((m) => ({ default: m.ReportsPanel })));
const DashboardsPanel = lazy(() => import("./panels/DashboardsPanel").then((m) => ({ default: m.DashboardsPanel })));
const PacksPanel = lazy(() => import("./panels/PacksPanel").then((m) => ({ default: m.PacksPanel })));
const AutomationPanel = lazy(() => import("./panels/AutomationPanel").then((m) => ({ default: m.AutomationPanel })));
const BackupsPanel = lazy(() => import("./panels/BackupsPanel").then((m) => ({ default: m.BackupsPanel })));
const RulesPanel = lazy(() => import("./panels/RulesPanel").then((m) => ({ default: m.RulesPanel })));
const NotificationsPanel = lazy(() => import("./panels/NotificationsPanel").then((m) => ({ default: m.NotificationsPanel })));
const HistoryPanel = lazy(() => import("./panels/HistoryPanel").then((m) => ({ default: m.HistoryPanel })));
const CommentsPanel = lazy(() => import("./panels/CommentsPanel").then((m) => ({ default: m.CommentsPanel })));
const PermissionsPanel = lazy(() => import("./panels/PermissionsPanel").then((m) => ({ default: m.PermissionsPanel })));
const AssistantPanel = lazy(() => import("./panels/AssistantPanel").then((m) => ({ default: m.AssistantPanel })));
const DocumentsPanel = lazy(() => import("./panels/DocumentsPanel").then((m) => ({ default: m.DocumentsPanel })));
const FileExplorerPanel = lazy(() => import("./panels/FileExplorerPanel").then((m) => ({ default: m.FileExplorerPanel })));

export function RailPanelContent({
  panel,
  onResult,
}: {
  panel: PanelId;
  onResult: (title: string, value: unknown, action: string) => void;
}) {
  switch (panel) {
    case "quality":
      return <QualityPanel />;
    case "resources":
      return <ResourcesPanel />;
    case "lookahead":
      return <LookaheadPanel />;
    case "cost":
      return <CostPanel />;
    case "scenarios":
      return <ScenariosPanel />;
    case "recovery":
      return <RecoveryPanel />;
    case "baselines":
      return <BaselinesPanel />;
    case "views":
      return <ViewsPanel />;
    case "reports":
      return <ReportsPanel />;
    case "dashboards":
      return <DashboardsPanel />;
    case "packs":
      return <PacksPanel />;
    case "automation":
      return <AutomationPanel />;
    case "backups":
      return <BackupsPanel onResult={onResult} />;
    case "rules":
      return <RulesPanel />;
    case "notifications":
      return <NotificationsPanel />;
    case "history":
      return <HistoryPanel />;
    case "comments":
      return <CommentsPanel />;
    case "permissions":
      return <PermissionsPanel />;
    case "documents":
      return <DocumentsPanel />;
    case "files":
      return <FileExplorerPanel />;
    case "assistant":
      return <AssistantPanel />;
    default:
      return null;
  }
}
