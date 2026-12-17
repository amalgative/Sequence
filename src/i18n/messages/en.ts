/**
 * Master English UI messages and canonical catalog phrase list.
 *
 * Every non-English locale bundle (`src/i18n/bundles/*.ts`) is statically tested
 * by `src/i18n/i18n.test.ts` for 100% key and placeholder parity against this file.
 */

export const MESSAGES_EN = {
  // Common actions & labels
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.delete": "Delete",
  "common.duplicate": "Duplicate",
  "common.edit": "Edit",
  "common.add": "Add",
  "common.remove": "Remove",
  "common.reset": "Reset",
  "common.search": "Search",
  "common.apply": "Apply",
  "common.done": "Done",
  "common.hide": "Hide",
  "common.show": "Show",
  "common.clear": "Clear",
  "common.preview": "Preview",
  "common.export": "Export",
  "common.import": "Import",
  "common.all": "All",
  "common.none": "None",
  "common.yes": "Yes",
  "common.no": "No",
  "common.loading": "Loading…",
  "common.name": "Name",
  "common.title": "Title",
  "common.status": "Status",
  "common.notes": "Notes",
  "common.actions": "Actions",
  "common.filter": "Filter",
  "common.filters": "Filters",
  "common.duration": "Duration",
  "common.start": "Start",
  "common.finish": "Finish",
  "common.color": "Color",
  "common.shape": "Shape",
  "common.width": "Width",
  "common.optional": "Optional",
  "common.default": "Default",
  "common.run": "Run",
  "common.create": "Create",
  "common.open": "Open",

  // App / Dockview workspace tabs
  "app.tab.schedule": "Schedule",
  "app.tab.grid": "Grid",
  "app.tab.gantt": "Gantt",
  "app.tab.board": "Board",
  "app.tab.calendar": "Calendar",
  "app.tab.network": "Network diagram",
  "app.tab.detail": "Row detail",
  "app.tab.milestoneMap": "Milestone map",
  "app.tab.dashboard": "Dashboard",
  "app.tab.report": "Report",
  "app.tab.myWork": "My work",
  "app.tab.snapshot": "Snapshots",
  "app.tab.scenarios": "Scenario comparison",
  "app.tab.levelling": "Resource levelling",

  // Start screen
  "start.language": "Language",
  "start.newProject": "New project or schedule…",
  "start.openFile": "Open file…",
  "start.openDemo": "Open Demo Schedule",
  "start.quickStart": "Quick start presets",
  "start.recent": "Recent files",
  "start.noRecent": "No recent files yet.",
  "start.clearRecent": "Clear recent",
  "start.removeRecent": "Remove from list",
  "start.installApp": "Install app",
  "start.installing": "Installing…",
  "start.released": "Released {date}",
  "start.built": "Built {date}",
  "start.releasedAndBuilt": "Released {released} · built {built}",

  // Status bar
  "status.saved": "Saved",
  "status.modified": "Modified",
  "status.saving": "Saving…",
  "status.noFile": "Untitled",
  "status.rows": "{count} rows",
  "status.rowSingle": "1 row",
  "status.selected": "{count} selected",
  "status.finish": "Finish {date}",
  "status.late": "Past finish target",
  "status.filtered": "Filtered",
  "status.calcAuto": "Auto",
  "status.calcManual": "Manual",
  "status.live": "Live",
  "status.livePeers": "Live · {count}",
  "status.offline": "Offline",
  "status.surfaceDesktop": "Desktop",
  "status.surfaceWeb": "Web",
  "status.zoomReset": "Reset zoom",

  // Command palette
  "palette.placeholder": "Search commands or type an action name…",
  "palette.empty": "No matching commands.",
  "palette.label": "Command palette",

  // Settings panel
  "settings.title": "Settings",
  "settings.searchPlaceholder": "Search settings…",
  "settings.noMatches": "No settings match \"{query}\".",
  "settings.reset": "Reset",
  "settings.resetToStandard": "Reset to standard",
  "settings.setAsStandard": "Set as workspace standard",
  "settings.lockPolicy": "Lock policy",
  "settings.unlockPolicy": "Unlock policy",
  "settings.scope.default": "Default",
  "settings.scope.user": "Your setting",
  "settings.scope.workspace": "Workspace",
  "settings.scope.policy": "Policy",
  "settings.scope.project": "Project",
  "settings.plannedHeading": "Specified, not built",
  "settings.plannedIntro": "These sections are reserved in the specification and are not yet configurable.",
  "settings.languageActive": "Resolved locale: {name}",

  // Grid & columns
  "grid.addRow": "+ Add row",
  "grid.empty": "No rows in this view yet.",
  "grid.addComment": "Comments…",
  "grid.viewComments": "Comments ({count})",
  "grid.col.row": "#",
  "grid.col.name": "Task Name",
  "grid.col.duration": "Duration",
  "grid.col.start": "Start",
  "grid.col.finish": "Finish",
  "grid.col.predecessors": "Predecessors",
  "grid.col.status": "Status",
  "grid.col.owner": "Owner",
  "grid.col.percent": "% Complete",
  "grid.col.cost": "Cost",
  "grid.col.totalFloat": "Total Float",
  "grid.col.freeFloat": "Free Float",
  "grid.col.critical": "Critical",
  "grid.col.notes": "Notes",

  // Gantt
  "gantt.day": "Day",
  "gantt.week": "Week",
  "gantt.month": "Month",
  "gantt.quarter": "Quarter",
  "gantt.year": "Year",
  "gantt.today": "Today",
  "gantt.fit": "Fit",
  "gantt.critical": "Critical",
  "gantt.styleBar": "Style bar…",
  "gantt.images": "Task images…",

  // Board
  "board.groupBy": "Group by",
  "board.allTags": "All tags",
  "board.addCard": "+ Add card",
  "board.empty": "No cards in this lane.",
  "board.selectedCount": "{count} selected",
  "board.moveToLane": "Move to lane",
  "board.addTag": "Add tag",
  "board.deleteSelected": "Delete selected",
  "board.clearSelection": "Clear selection",
  "board.comments": "Comments",
  "board.noDatesBanner": "Date-free workflow board",

  // Calendar
  "calendar.month": "Month",
  "calendar.week": "Week",
  "calendar.agenda": "Agenda",
  "calendar.today": "Today",
  "calendar.allPeople": "All assignees",
  "calendar.addOnDate": "Add task on {date}",
  "calendar.noTasks": "No scheduled tasks in this period.",

  // Network canvas
  "network.mode": "Mode",
  "network.mode.schedule": "Schedule",
  "network.mode.flow": "Flow",
  "network.mode.hierarchy": "Hierarchy",
  "network.mode.hybrid": "Hybrid",
  "network.allSheets": "All sheets",
  "network.autoArrange": "Auto-arrange",
  "network.snapGrid": "Snap grid",
  "network.statusLanes": "Status lanes",
  "network.fitView": "Fit",
  "network.exportSvg": "Export SVG",
  "network.routing": "Routing",
  "network.routing.curved": "Curved",
  "network.routing.orthogonal": "Elbow",
  "network.routing.straight": "Straight",
  "network.arrow": "Arrow",
  "network.line": "Line",
  "network.shape": "Shape",
  "network.connect": "Connect",
  "network.connectPrompt": "Click target card to connect…",
  "network.newCard": "+ New card",
  "network.newCardHere": "+ New card here",
  "network.editCardTitle": "Edit network card",
  "network.editCardMenu": "Edit card…",
  "network.duplicateCard": "Duplicate card",
  "network.deleteCard": "Delete card",
  "network.cardComments": "Comments…",
  "network.connectFromHere": "Connect from this card",
  "network.styleConnector": "Connector style",
  "network.arrowHead": "Arrowhead",
  "network.lineStyle": "Line style",
  "network.lineWidth": "Line width",
  "network.flowLabel": "Connector label",
  "network.deleteConnector": "Remove connector",
  "network.unscheduled": "Unscheduled",
  "network.criticalBadge": "Critical",

  // Network card shapes
  "shape.rect": "Rectangle",
  "shape.rounded": "Rounded",
  "shape.pill": "Pill / Terminal",
  "shape.diamond": "Diamond / Decision",
  "shape.hexagon": "Hexagon / Prep",
  "shape.parallelogram": "Data / Input",
  "shape.document": "Document",

  // Arrowhead & line styles
  "arrow.filled": "Filled",
  "arrow.open": "Open",
  "arrow.diamond": "Diamond",
  "arrow.circle": "Circle",
  "arrow.both": "Bidirectional",
  "arrow.none": "Line only",
  "line.solid": "Solid",
  "line.dashed": "Dashed",
  "line.dotted": "Dotted",

  // Row detail
  "detail.title": "Row detail",
  "detail.hide": "Hide",
  "detail.empty": "Select a task or card to inspect its schedule logic, dates, checklist, attachments, and comments.",
  "detail.why": "Schedule logic",
  "detail.dates": "Dates & float",
  "detail.drivers": "Driving predecessors",
  "detail.checklist": "Checklist",
  "detail.attachments": "Attachments",
  "detail.comments": "Comments",
  "detail.addChecklist": "+ Add checklist item",
  "detail.addAttachment": "Attach file…",

  // Comments modal & panel
  "comments.title": "Comments",
  "comments.empty": "No comments on this item yet.",
  "comments.placeholder": "Write a comment… Use @name to mention a teammate.",
  "comments.replyPlaceholder": "Write a reply…",
  "comments.reply": "Reply",
  "comments.post": "Post comment",
  "comments.resolve": "Resolve",
  "comments.reopen": "Reopen",
  "comments.resolved": "Resolved",
  "comments.authorLabel": "Commenting as",
  "comments.authorPlaceholder": "Enter your name…",
  "comments.saveAuthor": "Set name",

  // New Project / Schedule dialog
  "newDialog.title": "New project or schedule",
  "newDialog.cat.all": "All",
  "newDialog.cat.systems": "Project Systems",
  "newDialog.cat.design": "Design Phase",
  "newDialog.cat.schedules": "Schedules",
  "newDialog.cat.boards": "Boards",
  "newDialog.cat.networks": "Network & Flow",
  "newDialog.cat.templates": "Your Templates",
  "newDialog.projectName": "Name",
  "newDialog.startDate": "Start date",
  "newDialog.noDateHint": "Optional for non-date boards & flow networks",
  "newDialog.openInView": "Open in view",
  "newDialog.create": "Create",

  // Panels: Dashboards, Reports, Packs
  "dashboards.title": "Dashboards",
  "dashboards.starters": "Premade dashboards",
  "dashboards.open": "Open",
  "dashboards.addWidget": "Add widget",
  "dashboards.allSheets": "All project sheets",
  "reports.title": "Reports",
  "reports.premade": "Premade reports",
  "reports.custom": "Saved reports",
  "packs.title": "Report packs",
  "packs.premade": "Premade packs",
  "packs.bundleNow": "Bundle now",
} as const;

export type MessageKey = keyof typeof MESSAGES_EN;

/**
 * Exact English catalog phrases (menus, toolbar, panels, settings tree, presets, columns).
 * Mapped 1:1 in non-English bundles so canonical strings stay untouched in model tests while
 * UI chrome and system menus translate completely.
 */
export const CATALOG_PHRASES_EN: readonly string[] = [
  // Top-level menu titles
  "File", "Edit", "Insert", "Data", "Schedule", "Format", "View", "Report", "Tools", "Help",

  // File menu
  "New…", "Open…", "Open Recent", "(none yet)", "Save", "Save as…", "Save as template…",
  "Back up now", "Backups…", "Import", "CSV or TSV…", "Schedule XML…", "Spreadsheet…",
  "Workbook (all sheets)…", "XER…", "Quantities from Build…", "Task template…", "Export",
  "PDF…", "PPTX…", "CSV…", "Image…", "Gantt as PNG…", "Calendar file (ICS)…",
  "Calendar feed (webcal / ICS)…", "Schedule status for Build…", "Print / plot…", "Settings…",

  // Edit menu
  "Undo", "Redo", "Duplicate", "Delete row", "Lock row", "Unlock row",
  "Find and replace…", "Search everything…", "Copy Gantt as image", "Copy formatting",
  "Copy row formatting",

  // Insert menu
  "Row", "Recurring task…", "Change how it repeats…", "Indent", "Outdent", "Column…",
  "From task template…", "Save as task template…",

  // Data menu
  "Filter…", "Show only critical", "Clear all filters", "Sort…", "Clear sort",
  "Group by…", "Clear grouping", "Column type", "Text", "Number", "Date", "Duration",
  "Dropdown", "Checkbox", "Contact", "Column date format", "Use global default",
  "Conditional formatting…",

  // Schedule menu
  "Why is this date?", "Trace drivers", "Trace successors", "Clear trace",
  "Set the data date…", "Mark complete", "Mark not started", "Move a day earlier",
  "Move a day later", "Move a week earlier", "Move a week later", "Lengthen by a day",
  "Shorten by a day", "Link selected tasks", "Unlink selected tasks", "Hammock endpoints…",
  "Clear hammock", "Critical threshold…", "New rows are", "Auto", "Manual", "Recalculate",
  "Calculate", "Automatically", "Manually", "Baselines", "Take a baseline…",
  "Take project baseline (all sheets)…", "Align calendar & data date across sheets",
  "List baselines", "Compare against…", "Set the primary baseline…", "Constraints",
  "As soon as possible", "As late as possible", "Start no earlier than…", "Start no later than…",
  "Finish no earlier than…", "Finish no later than…", "Must start on…", "Must finish on…",
  "Set a deadline…", "Calendars…", "Run the quality check", "Look-ahead…",
  "Look-ahead as a spreadsheet…", "Level resources…", "Level selected tasks…", "Scenarios",
  "New scenario…", "Compare with live", "Compare scenarios…", "Merge back…",
  "Edit a scenario…", "Return to the live schedule", "Share a scenario with the room…",
  "Look at a shared scenario…", "Shared scenarios",

  // Format menu
  "Formatting & styles studio…", "Edit selected bar / row style…",
  "Saved styles & presets…", "Conditional formatting programming…",
  "Schedule look & grid density…", "Clear selected item style", "Row density",
  "Compact (22 px)", "Normal (26 px)", "Comfortable (34 px)", "Date format",
  "Rules", "List rules and what they do", "Add a rule", "Duplicate a rule…",
  "Disable a rule…", "Enable a rule…", "Move a rule up…", "Move a rule down…",
  "Delete a rule…", "List saved standards", "Save these rules as a standard…",
  "Apply a standard…", "Delete a standard…",

  // View menu & Toolbar
  "Grid", "Split", "Gantt", "Board", "Calendar", "Network", "Network diagram",
  "Row Detail", "Board swimlanes by person", "Board without swimlanes",
  "Move card a lane left", "Move card a lane right", "Calendar: one person's tasks…",
  "Milestone map", "Present milestone map", "Dashboard", "Saved views…", "Columns…",
  "Item & bar style…", "Panels", "Timescale", "Zoom out", "Zoom in", "Zoom to fit",
  "Zoom to selection", "Today", "Highlight critical path", "Toolbar", "Reset layout",
  "New window", "Collapse to level", "Expand all", "Add row", "Insert column",

  // Report menu
  "Reports…", "Dashboards…", "Report packs…", "Preview output…", "Export as PDF…",
  "Export as PPTX…", "Export as SVG…", "Output templates…", "New template…",
  "Duplicate template…",

  // Tools menu
  "Connect to the room", "Leave the room", "Offline changes", "Changes not yet sent…",
  "Send now", "Put back colleagues' values my offline changes replaced",
  "Keep my offline changes over colleagues' values", "Clear refused changes",
  "Profiles", "Scheduling", "Project management", "Reset to the shipped layout",
  "Automate", "Rules…", "Request an update…", "Request an approval…",

  // Help menu
  "Check for Updates…", "Documentation…", "Take the tour", "Keyboard shortcuts",
  "Customise keyboard shortcuts…", "License…", "Acknowledgements…", "Report an Issue…",
  "Request a Feature…", "Support Development…", "About Amalgative Sequence",

  // Activity bar panels
  "Schedule", "Row detail", "Views and filters", "Conditional formatting",
  "Automation", "Baselines", "Look-ahead", "Quality check", "Impact and recovery",
  "Scenarios", "Resources", "Cost", "Reports", "Dashboards", "Report packs",
  "Comments", "Notifications", "History", "Permissions", "AI Assistant",
  "Linked documents", "File Explorer", "Backups", "Settings",

  // Settings groups
  "General", "Interface", "Grid", "Scheduling", "Output", "Agent", "Collaboration", "Advanced",

  // Settings sections
  "Profiles", "Shortcuts", "License", "Updates, About", "Theme", "Layout",
  "Status bar", "Rows and columns", "Dates and units", "Calendars", "Defaults",
  "Progress", "Quality", "Templates", "Export", "AI", "MCP", "Sharing",
  "Notifications", "Server", "Data", "Developer", "New sheets",

  // Settings field labels
  "Language", "What opens on launch", "Autosave every", "Recent files remembered",
  "Back up on every save", "Backups: keep the last", "Backups: daily copies",
  "Backups: weekly copies", "Check for updates automatically", "Interface size",
  "Weekend shading", "Timeline grid lines", "Link line thickness",
  "Default bar corner radius", "Bar label font size", "Show progress shading",
  "Show Today marker", "Neck collapsed summaries", "Detail pane", "Row count",
  "Project finish", "Who else is here", "Desktop or web", "Default row height",
  "Frozen columns", "Band alternate rows", "Indentation guides", "First day of the week",
  "Duration display", "Group thousands", "New rows", "Constraint set by dragging",
  "Duration of a new row", "Headline % complete", "When both are stated",
  "Data-date reporting cadence", "High float and duration cut-off", "Tolerance",
  "Checks to leave out", "Default page size", "Image resolution",
  "Enable AI Assistant", "Provider", "Model", "Base URL", "Confirm schedule edits",
  "Local MCP bridge", "Bridge address", "Links expire after",
  "Links do not allow downloading", "Digest", "Quiet hours", "Quiet from",
  "Quiet until", "Most per hour", "Ask before a rule acts on more than",
  "Server address", "Your identity", "Display name", "Your colour",
  "Keep activity for (days)", "Verbose logging",

  // Common settings options
  "The demo programme", "An empty sheet", "The file I had open last",
  "Dark", "Light", "OLED black", "Custom", "Subtle tint", "Bold tint", "Diagonal hatch",
  "Off", "Both", "Vertical only", "Horizontal only", "None", "Below the schedule",
  "Beside the schedule", "Closed", "Monday", "Sunday", "Immediately", "Daily", "Weekly",
  "Auto — the engine owns the dates", "Manual — you own the dates",
  "% Complete (Duration)", "% Complete (Physical)", "% Complete (Units)",
  "Remaining duration", "Percentage complete", "Manual (no cadence)",
  "Weekly (every 7 days)", "Fortnightly (every 14 days)", "Monthly (same day next month)",

  // Project presets
  "Design-to-Construction System (SD · DD · CD · CA)",
  "Design Phase Schedule (30% · 60% · 90% · IFC)",
  "Design Phase Board (SD · DD · CD · IFC · CA)",
  "Phase-Gate Flow Network (Architect → DD → CD → CA)",
  "Design Phase Portfolio & Dashboard",
  "Blank Kanban Board (No Dates)",
  "Mood Board & Design Studio",
  "Blank Mood Board / Pinboard",
  "Blank Flowchart / Network (Plain)",
  "Process Flow Diagram (Plain)",
  "Hierarchy / WBS Tree Network (Plain)",
  "Dependency Network / PERT (Plain)",
  "Multi-View Project Workspace (Plain)",
  "Product & Release Launch System (Plain)",
  "Operations & Event Plan System (Plain)",

  // Premade Dashboards
  "Executive Summary", "Multi-Sheet Portfolio Overview",
  "Design Phase Gate (30% · 60% · 90% · IFC)", "Schedule Health & Resources",
  "Milestones & Deadlines Watch", "Weekly Field & Team Lookahead",
  "Risk, Critical Path & Float Watch", "Board & Tracker Overview",
  "Kanban Flow & WIP", "Cost & Change Control",

  // Premade Reports
  "Critical & Near-Critical Watch", "Incomplete & Open Work",
  "Milestones & Key Dates", "Grouped by Status / Phase",
  "Work by Owner / Assignee", "Cost & Budget Rollup",
  "All-Sheet Portfolio Summary", "Cross-Sheet Master Task List",

  // Premade Report Packs
  "Weekly Progress & Lookahead", "Executive Monthly Review",
  "Field & Trade Coordination", "Design Phase Gate Submittal",
  "Schedule Health & Audit Pack",

  // Workspace profiles & Mood Board / File Explorer chrome
  "Design Studio", "Executive & Reporting", "Field & Look-ahead", "Network & Systems", "Full Studio",
  "Workspace profiles", "＋ Save current settings…",
  "Kanban", "Mood Board", "Board mode", "Choose Folder…", "Places…", "Pin",
  "Images", "PDFs", "Drawings", "Schedules",
  "+ Add Files", "+ Note Card", "+ Swatch", "+ Frame", "Tidy", "Snap: On", "Snap: Off",
] as const;

export interface LocaleBundle {
  messages: Record<MessageKey, string>;
  phrases: Record<string, string>;
}
