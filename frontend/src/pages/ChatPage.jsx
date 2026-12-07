import React, { useCallback, useEffect, useRef, useState } from "react";
import AgentMonitor from "../components/AgentMonitor";
import ChatWindow from "../components/ChatWindow";
import ContextPanel from "../components/ContextPanel";
import FileUploader from "../components/FileUploader";
import OverviewDashboard from "../components/OverviewDashboard";
import ToastContainer from "../components/ToastContainer";
import UserAvatar from "../components/UserAvatar";
import WhatsAppView from "../components/WhatsAppView";
import AnalyticsPage from "./AnalyticsPage";
import HelpPage from "./HelpPage";
import ProfilePage from "./ProfilePage";
import SettingsPage from "./SettingsPage";
import {
  ActivityIcon,
  ChartIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  CloseIcon,
  DocumentsIcon,
  HelpCircleIcon,
  LogOutIcon,
  MenuIcon,
  MessageIcon,
  MonitorIcon,
  MoonIcon,
  OverviewIcon,
  PanelRightIcon,
  PlusIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
  WorkspaceIcon,
} from "../components/Icons";
import {
  deleteConversation,
  deleteDocument,
  getAnalyticsSummary,
  getBackendHealth,
  getConversations,
  getUploadedDocuments,
  uploadDocument,
} from "../services/api";
import { getDocumentExtension } from "../utils/workspace";

const INITIAL_MONITOR_AGENTS = {
  query_understanding: {
    name: "Query Understanding Agent",
    status: "not_started",
    description: "Analyzes and classifies the user query.",
  },
  retrieval: {
    name: "Retrieval Agent",
    status: "not_started",
    description: "Searches relevant document chunks using FAISS.",
  },
  clarification: {
    name: "Clarification Agent",
    status: "not_started",
    description: "Checks whether the query needs clarification.",
  },
  conversation_memory: {
    name: "Conversation Memory Agent",
    status: "not_started",
    description: "Retrieves and stores conversation history.",
  },
  structured_data: {
    name: "Structured Data Agent",
    status: "not_started",
    description:
      "Performs exact calculations and analytics on uploaded CSV datasets.",
  },
  response_generation: {
    name: "Response Generation Agent",
    status: "not_started",
    description: "Generates grounded answers using Gemini.",
  },
};

const VALID_VIEWS = [
  "overview",
  "workspace",
  "documents",
  "analytics",
  "agents",
  "whatsapp",
  "profile",
  "settings",
  "help",
];

function resolveInitialViewFromHash() {
  if (typeof window === "undefined") return "overview";
  const hash = window.location.hash.replace(/^#/, "").trim().toLowerCase();
  return VALID_VIEWS.includes(hash) ? hash : "overview";
}

export default function ChatPage({
  user,
  avatarUrl,
  onUserUpdate,
  onLogout,
  theme,
  onThemeChange,
  density,
  onDensityChange,
}) {
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [uploadedDocuments, setUploadedDocuments] = useState([]);
  const [loadingDocuments, setLoadingDocuments] = useState(true);
  const [documentsError, setDocumentsError] = useState("");

  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [requestedConversationId, setRequestedConversationId] = useState(null);

  const [analyticsSummary, setAnalyticsSummary] = useState(null);
  const [backendHealth, setBackendHealth] = useState(null); // { status: "ok" } | null
  const [backendHealthError, setBackendHealthError] = useState("");
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);
  const [monitorError, setMonitorError] = useState("");
  const [refreshingMonitor, setRefreshingMonitor] = useState(false);

  const [activeView, setActiveView] = useState(resolveInitialViewFromHash);
  const [chatSessionKey, setChatSessionKey] = useState(0);
  const [pendingPrompt, setPendingPrompt] = useState(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [contextPanelOpen, setContextPanelOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1360 : false
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef(null);
  const themeTriggerRef = useRef(null);

  const [liveAgents, setLiveAgents] = useState(INITIAL_MONITOR_AGENTS);
  const [lastExecutionMs, setLastExecutionMs] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [latestQueryDetails, setLatestQueryDetails] = useState(null);
  const [sessionStats, setSessionStats] = useState({
    queriesCount: 0,
    conversationId: null,
    messageCount: 0,
    lastQuestion: "",
  });

  const [toasts, setToasts] = useState([]);
  const nextToastIdRef = useRef(1);

  const [isDrawerViewport, setIsDrawerViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 1023px)").matches
      : false
  );

  const [isOverlayContextViewport, setIsOverlayContextViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 1279px)").matches
      : false
  );

  const mainRef = useRef(null);
  const sidebarRef = useRef(null);
  const menuButtonRef = useRef(null);
  const drawerCloseButtonRef = useRef(null);

  const pushToast = useCallback(
    ({ variant = "info", title = "", message, category = "general" }) => {
      if (!message) return;

      const prefs = user?.notifications;
      if (prefs && variant !== "error") {
        if (category === "document" && prefs.document_processing === false) {
          return;
        }
        if (category === "query" && prefs.query_alerts === false) {
          return;
        }
        if (category === "security" && prefs.security_alerts === false) {
          return;
        }
      }

      const id = `toast-${Date.now()}-${nextToastIdRef.current}`;
      nextToastIdRef.current += 1;

      setToasts((prev) => [...prev.slice(-3), { id, variant, title, message }]);

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    [user?.notifications]
  );

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const navigateTo = useCallback(
    (viewId, { pushHistory = true } = {}) => {
      const target = VALID_VIEWS.includes(viewId) ? viewId : "overview";
      setActiveView(target);
      if (typeof window !== "undefined") {
        const expectedHash = `#${target}`;
        if (window.location.hash !== expectedHash) {
          if (pushHistory) {
            window.history.pushState({ view: target }, "", expectedHash);
          } else {
            window.history.replaceState({ view: target }, "", expectedHash);
          }
        }
      }
      if (isDrawerViewport) {
        setDrawerOpen(false);
      }
    },
    [isDrawerViewport]
  );

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    if (!window.location.hash) {
      window.history.replaceState(
        { view: activeView },
        "",
        `#${activeView}`
      );
    }

    const handlePopState = () => {
      const target = resolveInitialViewFromHash();
      setActiveView(target);
      setDrawerOpen(false);
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("hashchange", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("hashchange", handlePopState);
    };
  }, []);

  const loadDocuments = useCallback(async () => {
    try {
      setDocumentsError("");
      const result = await getUploadedDocuments();
      const documents = result.documents || [];

      setUploadedDocuments(documents);
      setSelectedDocument((current) => {
        if (
          current &&
          !documents.some(
            (item) => item.document_id === current.document_id
          )
        ) {
          return null;
        }
        return current;
      });
    } catch (err) {
      setDocumentsError(
        err instanceof Error
          ? err.message
          : "Unable to load uploaded documents."
      );
    } finally {
      setLoadingDocuments(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const result = await getConversations();
      setConversations(result.conversations || []);
    } catch {
      // Conversations failure stays non-fatal on initial load.
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const loadAnalytics = useCallback(async () => {
    setRefreshingMonitor(true);
    setMonitorError("");
    setBackendHealthError("");

    const [healthResult, summaryResult] = await Promise.allSettled([
      getBackendHealth(),
      getAnalyticsSummary(),
    ]);

    if (healthResult.status === "fulfilled") {
      setBackendHealth(healthResult.value);
    } else {
      setBackendHealth(null);
      setBackendHealthError(
        healthResult.reason instanceof Error
          ? healthResult.reason.message
          : "Health check failed."
      );
    }

    if (summaryResult.status === "fulfilled") {
      setAnalyticsSummary(summaryResult.value);
    } else {
      setMonitorError(
        summaryResult.reason instanceof Error
          ? summaryResult.reason.message
          : "Unable to fetch backend telemetry."
      );
    }

    setLoadingTelemetry(false);
    setRefreshingMonitor(false);
  }, []);

  useEffect(() => {
    loadDocuments();
    loadConversations();
    loadAnalytics();
  }, [loadDocuments, loadConversations, loadAnalytics]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }

    const drawerQuery = window.matchMedia("(max-width: 1023px)");
    const contextQuery = window.matchMedia("(max-width: 1279px)");

    const handleDrawerChange = (event) => {
      setIsDrawerViewport(event.matches);
      if (!event.matches) {
        setDrawerOpen(false);
      }
    };

    const handleContextChange = (event) => {
      setIsOverlayContextViewport(event.matches);
      if (event.matches) {
        setContextPanelOpen(false);
      }
    };

    setIsDrawerViewport(drawerQuery.matches);
    setIsOverlayContextViewport(contextQuery.matches);

    drawerQuery.addEventListener("change", handleDrawerChange);
    contextQuery.addEventListener("change", handleContextChange);

    return () => {
      drawerQuery.removeEventListener("change", handleDrawerChange);
      contextQuery.removeEventListener("change", handleContextChange);
    };
  }, []);

  useEffect(() => {
    const mainElement = mainRef.current;
    if (mainElement) {
      mainElement.inert = isDrawerViewport && drawerOpen;
    }

    const sidebarElement = sidebarRef.current;
    if (sidebarElement) {
      sidebarElement.inert = isDrawerViewport && !drawerOpen;
    }
  }, [isDrawerViewport, drawerOpen]);

  const closeDrawer = useCallback((restoreFocus = false) => {
    setDrawerOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        menuButtonRef.current?.focus();
      });
    }
  }, []);

  useEffect(() => {
    if (!isDrawerViewport || !drawerOpen) {
      return undefined;
    }

    drawerCloseButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer(true);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDrawerViewport, drawerOpen, closeDrawer]);

  const handleChatActivityUpdate = useCallback((payload) => {
    if (!payload) return;
    if (payload.agents) setLiveAgents(payload.agents);
    if ("lastExecutionMs" in payload) setLastExecutionMs(payload.lastExecutionMs);
    if ("lastUpdatedAt" in payload) setLastUpdatedAt(payload.lastUpdatedAt);
    if ("latestQueryDetails" in payload) {
      setLatestQueryDetails(payload.latestQueryDetails);
    }
    if (payload.sessionStats) setSessionStats(payload.sessionStats);
  }, []);

  const handleAnalyticsUsage = useCallback(
    (response) => {
      if (!response) return;
      const nowTime = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      if (response.agents) {
        setLiveAgents((prev) => ({ ...prev, ...response.agents }));
        setLastUpdatedAt(nowTime);
      }
      setSessionStats((prev) => ({
        ...prev,
        queriesCount: prev.queriesCount + 1,
      }));
      loadAnalytics();
      loadConversations();
    },
    [loadAnalytics, loadConversations]
  );

  function handleNewWorkspace() {
    setChatSessionKey((previous) => previous + 1);
    setLiveAgents(INITIAL_MONITOR_AGENTS);
    setLastExecutionMs(null);
    setLastUpdatedAt(null);
    setLatestQueryDetails(null);
    setSessionStats((prev) => ({
      ...prev,
      conversationId: null,
      messageCount: 0,
      lastQuestion: "",
    }));
    navigateTo("workspace");
  }

  function handleSelectDocumentAndChat(doc) {
    setSelectedDocument(doc || null);
    navigateTo("workspace");
  }

  function handleOpenConversation(targetId) {
    setRequestedConversationId(targetId);
    navigateTo("workspace");
  }

  async function handleDeleteDocumentFromOverview(doc) {
    if (!doc?.document_id) return;
    await deleteDocument(doc.document_id);
    if (selectedDocument?.document_id === doc.document_id) {
      setSelectedDocument(null);
    }
    await Promise.all([loadDocuments(), loadAnalytics()]);
    notify?.({
      type: "success",
      title: "Document deleted",
      message: `${getDocumentExtension(doc)} file was removed from your library.`,
    });
  }

  async function handleDeleteConversationFromOverview(conv) {
    if (!conv?.conversation_id) return;
    await deleteConversation(conv.conversation_id);
    if (sessionStats.conversationId === conv.conversation_id) {
      setChatSessionKey((previous) => previous + 1);
      setLiveAgents(INITIAL_MONITOR_AGENTS);
      setLastExecutionMs(null);
      setLastUpdatedAt(null);
      setLatestQueryDetails(null);
      setSessionStats((prev) => ({
        ...prev,
        conversationId: null,
        messageCount: 0,
        lastQuestion: "",
      }));
    }
    if (requestedConversationId === conv.conversation_id) {
      setRequestedConversationId(null);
    }
    await Promise.all([loadConversations(), loadAnalytics()]);
    notify?.({
      type: "success",
      title: "Conversation deleted",
      message: `"${conv.title || "Conversation"}" and its messages were deleted.`,
    });
  }

  function handleQuickAskFromOverview(promptText) {
    const text = (promptText || "").trim();
    if (!text) return;
    setPendingPrompt({ id: `${Date.now()}-${Math.random()}`, text });
    navigateTo("workspace");
  }

  async function handleQuickUploadFromOverview(file) {
    const result = await uploadDocument(file);
    const ext = `.${(file.name.split(".").pop() || "").toLowerCase()}`;
    const uploadedDoc = {
      document_id: result.document_id,
      original_filename: result.original_filename || file.name,
      file_type: ext || `.${getDocumentExtension(file.name).toLowerCase()}`,
      size_bytes: file.size,
    };
    await loadDocuments();
    await loadAnalytics();
    setSelectedDocument(uploadedDoc);
    pushToast({
      variant: result.duplicate ? "info" : "success",
      title: result.duplicate ? "Duplicate document" : "Document indexed",
      message: result.duplicate
        ? `${uploadedDoc.original_filename} is already indexed and selected.`
        : `${uploadedDoc.original_filename} uploaded and selected as active scope.`,
      category: "document",
    });
    navigateTo("workspace");
  }

  useEffect(() => {
    if (!themeMenuOpen) return undefined;

    function handleOutsideClick(event) {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(event.target)
      ) {
        setThemeMenuOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setThemeMenuOpen(false);
        themeTriggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [themeMenuOpen]);

  const workspaceNavigation = [
    { id: "overview", label: "Overview", Icon: OverviewIcon },
    { id: "workspace", label: "Chat Workspace", Icon: WorkspaceIcon },
    { id: "documents", label: "Documents", Icon: DocumentsIcon },
    { id: "analytics", label: "Analytics", Icon: ChartIcon },
    { id: "agents", label: "Agent Monitor", Icon: ActivityIcon },
    { id: "whatsapp", label: "WhatsApp", Icon: MessageIcon },
  ];

  const accountNavigation = [
    { id: "profile", label: "Profile", Icon: UserIcon },
    { id: "settings", label: "Settings", Icon: SettingsIcon },
    { id: "help", label: "Help & Guide", Icon: HelpCircleIcon },
  ];

  const pageTitles = {
    overview: {
      title: "Overview",
      subtitle:
        "Monitor documents, saved conversations, and workspace telemetry.",
    },
    workspace: {
      title: "Chat Workspace",
      subtitle:
        "Ask document-grounded questions and analyze structured CSV datasets.",
    },
    documents: {
      title: "Documents",
      subtitle: "Upload, inspect, search, filter, or delete knowledge files.",
    },
    analytics: {
      title: "Analytics",
      subtitle:
        "Inspect CSV dataset profiles, statistical summaries, and distributions.",
    },
    agents: {
      title: "Agent Monitor",
      subtitle:
        "Execution telemetry for the 6-agent orchestrator pipeline.",
    },
    whatsapp: {
      title: "WhatsApp",
      subtitle:
        "View linking status, generate codes, and retry failed deliveries.",
    },
    profile: {
      title: "Profile",
      subtitle: "Manage your personal details and profile avatar.",
    },
    settings: {
      title: "Settings",
      subtitle:
        "Manage theme preferences, notifications, password, and sessions.",
    },
    help: {
      title: "Help & Guide",
      subtitle:
        "Supported file types, analytics commands, and workspace shortcuts.",
    },
  };

  const currentPage = pageTitles[activeView] || pageTitles.overview;

  useEffect(() => {
    document.title = `${currentPage.title} — IntelliQuery`;
  }, [currentPage.title]);

  const agentStatuses = Object.values(liveAgents || {});
  const failedAgentCount = agentStatuses.filter(
    (a) => a?.status === "error"
  ).length;
  const activeAgentCount = agentStatuses.filter(
    (a) => a?.status === "running"
  ).length;

  const systemHealth = (() => {
    if (loadingTelemetry && !backendHealth && !analyticsSummary) {
      return {
        state: "loading",
        label: "Checking...",
        detail: "Verifying backend health and workspace telemetry.",
      };
    }

    const healthOk = backendHealth?.status === "ok";
    const telemetryOk = analyticsSummary?.status === "active";

    if (!healthOk && (backendHealthError || monitorError)) {
      return {
        state: "unavailable",
        label: "API Offline",
        detail: backendHealthError || monitorError || "Backend API unreachable.",
      };
    }

    if (
      monitorError ||
      documentsError ||
      !telemetryOk ||
      failedAgentCount > 0
    ) {
      const detail =
        failedAgentCount > 0
          ? `${failedAgentCount} agent step failed`
          : monitorError || documentsError || "Partial service degradation.";
      return {
        state: "degraded",
        label: "Degraded",
        detail,
      };
    }

    return {
      state: "ready",
      label: activeAgentCount > 0 ? "Processing" : "System Ready",
      detail: "Backend API (/health) and workspace analytics active.",
    };
  })();

  const isCollapsedDesktop = !isDrawerViewport && sidebarCollapsed;

  return (
    <div
      className={`workspace-layout ${
        isCollapsedDesktop ? "sidebar-collapsed" : ""
      } ${
        contextPanelOpen && !isOverlayContextViewport ? "context-open" : ""
      }`}
    >
      <div
        className={`workspace-sidebar-backdrop ${
          isDrawerViewport && drawerOpen ? "open" : ""
        }`}
        aria-hidden="true"
        onClick={() => closeDrawer(true)}
      />

      {/* A. Collapsible Left Sidebar & Mobile Drawer */}
      <aside
        ref={sidebarRef}
        id="workspace-sidebar"
        className={`workspace-sidebar ${
          isDrawerViewport && drawerOpen ? "open" : ""
        } ${isCollapsedDesktop ? "collapsed" : ""}`}
        role={isDrawerViewport && drawerOpen ? "dialog" : undefined}
        aria-modal={isDrawerViewport && drawerOpen ? "true" : undefined}
        aria-label={
          isDrawerViewport && drawerOpen
            ? "Workspace navigation"
            : "Primary sidebar"
        }
        aria-hidden={isDrawerViewport && !drawerOpen ? "true" : undefined}
      >
        <div className="workspace-sidebar-header">
          <div className="workspace-brand">
            <div className="workspace-brand-icon" aria-hidden="true">
              IQ
            </div>
            {!isCollapsedDesktop && (
              <div className="workspace-brand-text">
                <h2>IntelliQuery</h2>
                <span>AI Workspace</span>
              </div>
            )}
          </div>

          {!isDrawerViewport ? (
            <button
              type="button"
              className="workspace-collapse-btn"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-expanded={!sidebarCollapsed}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <ChevronsLeftIcon
                size={16}
                className={sidebarCollapsed ? "chevron-rotated-180" : ""}
              />
            </button>
          ) : (
            <button
              ref={drawerCloseButtonRef}
              type="button"
              className="workspace-drawer-close"
              onClick={() => closeDrawer(true)}
              aria-label="Close navigation menu"
            >
              <CloseIcon size={18} />
            </button>
          )}
        </div>

        <button
          className="workspace-new-chat"
          type="button"
          onClick={handleNewWorkspace}
          title="New Chat"
        >
          <PlusIcon size={16} />
          {!isCollapsedDesktop && <span>New chat</span>}
        </button>

        <div className="workspace-nav-section">
          {!isCollapsedDesktop && (
            <p className="workspace-nav-heading">Workspace</p>
          )}

          <nav className="workspace-navigation" aria-label="Primary">
            {workspaceNavigation.map((item) => {
              const { Icon } = item;
              const isActive = activeView === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  className={`workspace-nav-item ${isActive ? "active" : ""}`}
                  onClick={() => navigateTo(item.id)}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={isCollapsedDesktop ? item.label : undefined}
                  title={isCollapsedDesktop ? item.label : undefined}
                >
                  <span className="workspace-nav-symbol">
                    <Icon size={17} />
                  </span>
                  {!isCollapsedDesktop && <span>{item.label}</span>}
                  {isActive && <span className="workspace-nav-indicator" />}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="workspace-nav-section">
          {!isCollapsedDesktop && (
            <p className="workspace-nav-heading">Account</p>
          )}

          <nav className="workspace-navigation" aria-label="Account and Preferences">
            {accountNavigation.map((item) => {
              const { Icon } = item;
              const isActive = activeView === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  className={`workspace-nav-item ${isActive ? "active" : ""}`}
                  onClick={() => navigateTo(item.id)}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={isCollapsedDesktop ? item.label : undefined}
                  title={isCollapsedDesktop ? item.label : undefined}
                >
                  <span className="workspace-nav-symbol">
                    <Icon size={17} />
                  </span>
                  {!isCollapsedDesktop && <span>{item.label}</span>}
                  {isActive && <span className="workspace-nav-indicator" />}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="workspace-sidebar-bottom">
          <div className="sidebar-bottom-wave" aria-hidden="true">
            <svg viewBox="0 0 260 90" preserveAspectRatio="none">
              <path
                d="M0,46 C65,12 145,74 260,28 L260,90 L0,90 Z"
                fill="currentColor"
              />
            </svg>
          </div>

          <button
            type="button"
            className="workspace-user-card-btn"
            onClick={() => navigateTo("profile")}
            title="Open profile"
            aria-label="Open user profile"
          >
            <UserAvatar
              user={user}
              avatarUrl={avatarUrl}
              size="sm"
              decorative
              className="workspace-avatar"
            />
            {!isCollapsedDesktop && (
              <>
                <div className="workspace-user-info">
                  <strong>{user?.name || user?.email || "Account"}</strong>
                  <span>{user?.email || ""}</span>
                </div>
                <ChevronRightIcon
                  size={15}
                  className="workspace-user-chevron"
                />
              </>
            )}
          </button>

          <button
            type="button"
            className="workspace-signout"
            onClick={onLogout}
            aria-label={isCollapsedDesktop ? "Sign out" : undefined}
            title={isCollapsedDesktop ? "Sign out" : undefined}
          >
            <LogOutIcon size={16} />
            {!isCollapsedDesktop && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* B. Main Workspace Area */}
      <div ref={mainRef} className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-topbar-left">
            <button
              ref={menuButtonRef}
              type="button"
              className="workspace-menu-button"
              aria-label="Open navigation menu"
              aria-expanded={isDrawerViewport ? drawerOpen : undefined}
              aria-controls="workspace-sidebar"
              onClick={() => {
                setContextPanelOpen(false);
                setDrawerOpen(true);
              }}
            >
              <MenuIcon size={18} />
            </button>

            <div className="workspace-breadcrumb">
              <span>IntelliQuery</span>
              <span className="breadcrumb-separator" aria-hidden="true">
                /
              </span>
              <strong>{currentPage.title}</strong>
            </div>
          </div>

          <div className="workspace-topbar-right">
            <span
              className={`workspace-status is-${systemHealth.state}`}
              title={systemHealth.detail}
            >
              <span className="status-dot" aria-hidden="true" />
              {systemHealth.label}
            </span>

            <div className="topbar-theme-menu" ref={themeMenuRef}>
              <button
                ref={themeTriggerRef}
                type="button"
                className="btn-secondary topbar-theme-btn"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                aria-label={`Color theme: ${theme}. Change theme`}
                onClick={() => setThemeMenuOpen((prev) => !prev)}
              >
                {theme === "dark" ? (
                  <MoonIcon size={14} />
                ) : theme === "system" ? (
                  <MonitorIcon size={14} />
                ) : (
                  <SunIcon size={14} />
                )}
                <span className="topbar-theme-label">
                  {theme === "dark"
                    ? "Dark"
                    : theme === "system"
                      ? "System"
                      : "Light"}
                </span>
                <ChevronDownIcon size={13} />
              </button>

              {themeMenuOpen && (
                <div
                  className="topbar-theme-popover"
                  role="menu"
                  aria-label="Theme selection"
                >
                  {[
                    { id: "light", label: "Light", Icon: SunIcon },
                    { id: "dark", label: "Dark", Icon: MoonIcon },
                    { id: "system", label: "System", Icon: MonitorIcon },
                  ].map((option) => {
                    const { Icon } = option;
                    const active = theme === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={`topbar-theme-option ${
                          active ? "active" : ""
                        }`}
                        onClick={() => {
                          onThemeChange(option.id);
                          setThemeMenuOpen(false);
                          themeTriggerRef.current?.focus();
                        }}
                      >
                        <Icon size={14} />
                        <span>{option.label}</span>
                        {active && (
                          <CheckIcon
                            size={13}
                            className="topbar-theme-check"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              className={`btn-secondary topbar-panel-btn ${
                contextPanelOpen ? "active" : ""
              }`}
              onClick={() => setContextPanelOpen((prev) => !prev)}
              aria-expanded={contextPanelOpen}
              title="Toggle AI Assistant & workspace details panel"
            >
              {isCollapsedDesktop || contextPanelOpen ? (
                <PanelRightIcon size={15} />
              ) : (
                <SparklesIcon size={15} />
              )}
              <span className="topbar-panel-label">AI Assistant</span>
            </button>

            <button
              type="button"
              className="workspace-topbar-avatar-btn"
              onClick={() => navigateTo("profile")}
              aria-label="Open profile"
              title={
                user?.name
                  ? `${user.name}${user.email ? ` (${user.email})` : ""}`
                  : user?.email || "Profile"
              }
            >
              <UserAvatar user={user} avatarUrl={avatarUrl} size="sm" decorative />
            </button>
          </div>
        </header>

        <div className="workspace-body-frame">
          <main className="workspace-content">
            {activeView !== "overview" && activeView !== "workspace" && (
              <div className="workspace-page-heading">
                <div>
                  <p className="workspace-eyebrow">IntelliQuery Platform</p>
                  <h1>{currentPage.title}</h1>
                  <p>{currentPage.subtitle}</p>
                </div>

                {activeView === "documents" && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => navigateTo("workspace")}
                  >
                    <WorkspaceIcon size={15} />
                    <span>Open Chat Workspace</span>
                  </button>
                )}
              </div>
            )}

            {activeView === "overview" && (
              <OverviewDashboard
                user={user}
                documents={uploadedDocuments}
                conversations={conversations}
                selectedDocument={selectedDocument}
                loadingDocuments={loadingDocuments}
                loadingConversations={loadingConversations}
                analyticsSummary={analyticsSummary}
                systemHealth={systemHealth}
                sessionStats={sessionStats}
                agents={liveAgents}
                lastExecutionMs={lastExecutionMs}
                onNavigate={(view) => navigateTo(view)}
                onNewChat={handleNewWorkspace}
                onSelectDocument={setSelectedDocument}
                onSelectDocumentAndChat={handleSelectDocumentAndChat}
                onOpenConversation={handleOpenConversation}
                onDeleteDocument={handleDeleteDocumentFromOverview}
                onDeleteConversation={handleDeleteConversationFromOverview}
                onQuickAsk={handleQuickAskFromOverview}
                onQuickUploadAndAsk={handleQuickUploadFromOverview}
              />
            )}

            {/* Keep ChatWindow mounted across view switches */}
            <div
              className="workspace-chat-view"
              hidden={activeView !== "workspace"}
              style={
                activeView !== "workspace" ? { display: "none" } : undefined
              }
            >
              <h1 className="visually-hidden">Chat Workspace</h1>
              <ChatWindow
                key={chatSessionKey}
                user={user}
                avatarUrl={avatarUrl}
                selectedDocument={selectedDocument}
                onSelectDocument={setSelectedDocument}
                documents={uploadedDocuments}
                conversations={conversations}
                onRefreshDocuments={loadDocuments}
                onRefreshConversations={() => {
                  loadConversations();
                  loadAnalytics();
                }}
                requestedConversation={requestedConversationId}
                onConversationRequestHandled={() =>
                  setRequestedConversationId(null)
                }
                pendingPrompt={pendingPrompt}
                onPendingPromptHandled={() => setPendingPrompt(null)}
                onActivityUpdate={handleChatActivityUpdate}
                contextPanelOpen={contextPanelOpen}
                onToggleContextPanel={() =>
                  setContextPanelOpen((prev) => !prev)
                }
                onToast={pushToast}
              />
            </div>

            {activeView === "documents" && (
              <section className="workspace-documents-view">
                <FileUploader
                  selectedDocument={selectedDocument}
                  onSelectDocument={setSelectedDocument}
                  documents={uploadedDocuments}
                  loadingDocuments={loadingDocuments}
                  documentsError={documentsError}
                  onRefreshDocuments={loadDocuments}
                  onOpenChatWithDocument={handleSelectDocumentAndChat}
                  onToast={pushToast}
                />
              </section>
            )}

            {activeView === "analytics" && (
              <AnalyticsPage
                documents={uploadedDocuments}
                loadingDocuments={loadingDocuments}
                analyticsSummary={analyticsSummary}
                onNavigateDocuments={() => navigateTo("documents")}
                onRecordQueryUsage={handleAnalyticsUsage}
                onToast={pushToast}
              />
            )}

            {activeView === "agents" && (
              <section className="workspace-agents-view">
                <AgentMonitor
                  agents={liveAgents}
                  lastExecutionMs={lastExecutionMs}
                  lastUpdatedAt={lastUpdatedAt}
                  onRefresh={loadAnalytics}
                  refreshing={refreshingMonitor}
                  monitorError={monitorError}
                />
              </section>
            )}

            {activeView === "whatsapp" && <WhatsAppView onToast={pushToast} />}

            {activeView === "profile" && (
              <ProfilePage
                user={user}
                avatarUrl={avatarUrl}
                onUserUpdate={onUserUpdate}
                onOpenSecuritySettings={() => navigateTo("settings")}
                onToast={pushToast}
              />
            )}

            {activeView === "settings" && (
              <SettingsPage
                user={user}
                avatarUrl={avatarUrl}
                onOpenProfile={() => navigateTo("profile")}
                onUserUpdate={onUserUpdate}
                onLogout={onLogout}
                theme={theme}
                onThemeChange={onThemeChange}
                density={density}
                onDensityChange={onDensityChange}
                onToast={pushToast}
              />
            )}

            {activeView === "help" && <HelpPage onNavigate={navigateTo} />}
          </main>

          {/* C. Optional Collapsible Right-Side Contextual Panel */}
          <ContextPanel
            isOpen={contextPanelOpen}
            isOverlayViewport={isOverlayContextViewport}
            onClose={() => setContextPanelOpen(false)}
            activeView={activeView}
            documents={uploadedDocuments}
            conversations={conversations}
            selectedDocument={selectedDocument}
            onClearSelectedDocument={() => setSelectedDocument(null)}
            agents={liveAgents}
            lastExecutionMs={lastExecutionMs}
            lastUpdatedAt={lastUpdatedAt}
            latestQueryDetails={latestQueryDetails}
            analyticsSummary={analyticsSummary}
            monitorError={monitorError}
            systemHealth={systemHealth}
            onNavigate={(view) => navigateTo(view)}
            onOpenConversation={handleOpenConversation}
            onOpenAgentMonitor={() => {
              navigateTo("agents");
              if (isOverlayContextViewport) setContextPanelOpen(false);
            }}
          />
        </div>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
