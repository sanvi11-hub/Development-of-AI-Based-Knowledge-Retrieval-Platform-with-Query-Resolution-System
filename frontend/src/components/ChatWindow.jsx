import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import AgentMonitor from "./AgentMonitor";
import ConfirmDialog from "./ConfirmDialog";
import UserAvatar from "./UserAvatar";
import {
  ActivityIcon,
  ChartIcon,
  CheckIcon,
  ChevronDownIcon,
  CompareIcon,
  CopyIcon,
  DocumentsIcon,
  EditIcon,
  MicIcon,
  PanelRightIcon,
  PaperclipIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  SparklesIcon,
  StopIcon,
  TrashIcon,
  VolumeIcon,
} from "./Icons";
import {
  askQuestion,
  clearConversationMessages,
  deleteConversation,
  getConversationHistory,
  updateConversation,
  uploadDocument,
} from "../services/api";
import {
  formatElapsedMs,
  getDocumentName,
  MAX_UPLOAD_SIZE_MB,
  SUPPORTED_FILE_EXTENSIONS,
} from "../utils/workspace";

const INITIAL_AGENTS = {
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
  structured_data: {
    name: "Structured Data Agent",
    status: "not_started",
    description: "Performs exact calculations and analytics on CSV datasets.",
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
  response_generation: {
    name: "Response Generation Agent",
    status: "not_started",
    description: "Generates grounded answers using Gemini.",
  },
};

const SUGGESTED_PROMPTS = [
  {
    Icon: DocumentsIcon,
    title: "Summarize a document",
    description: "Extract the key points from an uploaded document.",
    prompt: "Summarize the key points from my uploaded document.",
  },
  {
    Icon: SearchIcon,
    title: "Find information",
    description: "Find specific information across my documents.",
    prompt: "What are the most important facts in my documents?",
  },
  {
    Icon: ChartIcon,
    title: "Analyze a dataset",
    description: "Explore patterns and statistics in a CSV dataset.",
    prompt: "Analyze the dataset and explain its key statistics.",
  },
  {
    Icon: CompareIcon,
    title: "Compare information",
    description: "Compare related information from available sources.",
    prompt: "Compare the important findings in my available documents.",
  },
];

function createFreshAgents() {
  return Object.fromEntries(
    Object.entries(INITIAL_AGENTS).map(([key, agent]) => [
      key,
      { ...agent, status: "not_started" },
    ])
  );
}

export default function ChatWindow({
  user = null,
  avatarUrl = null,
  selectedDocument,
  onSelectDocument,
  documents = [],
  conversations = [],
  onRefreshDocuments,
  onRefreshConversations,
  requestedConversation = null,
  onConversationRequestHandled,
  pendingPrompt = null,
  onPendingPromptHandled,
  onActivityUpdate,
  contextPanelOpen = false,
  onToggleContextPanel,
  onToast,
}) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [conversationId, setConversationId] = useState(null);
  const [conversationTitle, setConversationTitle] = useState("New Workspace");
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState("");
  const [agents, setAgents] = useState(createFreshAgents);
  const [showInlineAgents, setShowInlineAgents] = useState(false);
  const [lastExecutionMs, setLastExecutionMs] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [latestQueryDetails, setLatestQueryDetails] = useState(null);

  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [managingConv, setManagingConv] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null); // "clear" | "delete" | null

  const [listening, setListening] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const [copiedMessageId, setCopiedMessageId] = useState(null);
  const [voiceError, setVoiceError] = useState("");

  const [attaching, setAttaching] = useState(false);
  const [attachProgress, setAttachProgress] = useState(0);
  const [attachError, setAttachError] = useState("");

  const bottomRef = useRef(null);
  const recognitionRef = useRef(null);
  const activeUtteranceRef = useRef(null);
  const nextMessageIdRef = useRef(1);
  const attachInputRef = useRef(null);
  const queriesCountRef = useRef(0);
  const copyTimerRef = useRef(null);

  function createMessageId() {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return crypto.randomUUID();
    }

    const id = `msg-${Date.now()}-${nextMessageIdRef.current}`;
    nextMessageIdRef.current += 1;
    return id;
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      activeUtteranceRef.current = null;
      clearTimeout(copyTimerRef.current);

      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const syncActivity = useCallback(
    ({
      nextAgents = agents,
      nextMessages = messages,
      nextConversationId = conversationId,
      nextElapsedMs = lastExecutionMs,
      nextUpdatedAt = lastUpdatedAt,
      nextDetails = latestQueryDetails,
    } = {}) => {
      if (typeof onActivityUpdate !== "function") return;

      const lastUserMessage = [...nextMessages]
        .reverse()
        .find((item) => item.role === "user");

      onActivityUpdate({
        agents: nextAgents,
        lastExecutionMs: nextElapsedMs,
        lastUpdatedAt: nextUpdatedAt,
        latestQueryDetails: nextDetails,
        sessionStats: {
          queriesCount: queriesCountRef.current,
          conversationId: nextConversationId,
          messageCount: nextMessages.length,
          lastQuestion: lastUserMessage?.content || "",
        },
      });
    },
    [
      agents,
      conversationId,
      lastExecutionMs,
      lastUpdatedAt,
      latestQueryDetails,
      messages,
      onActivityUpdate,
    ]
  );

  const loadExistingConversation = useCallback(
    async (targetId) => {
      if (!targetId || loadingHistory) return;

      setLoadingHistory(true);
      setError("");
      setRenaming(false);

      try {
        const result = await getConversationHistory(targetId);
        const restored = (result.messages || []).map((msg, idx) => ({
          id: msg.id || `hist-${targetId}-${idx}`,
          role: msg.role,
          content: msg.content,
        }));

        const matchedConv = conversations.find(
          (c) => c.conversation_id === targetId
        );
        const nextTitle =
          result.title || matchedConv?.title || "Saved Conversation";

        if (result.document_id && typeof onSelectDocument === "function") {
          const matchedDoc = documents.find(
            (d) => d.document_id === result.document_id
          );
          if (matchedDoc) {
            onSelectDocument(matchedDoc);
          }
        }

        const freshAgents = createFreshAgents();
        setConversationId(targetId);
        setConversationTitle(nextTitle);
        setMessages(restored);
        setAgents(freshAgents);
        setLastExecutionMs(null);
        setLastUpdatedAt(null);

        syncActivity({
          nextAgents: freshAgents,
          nextMessages: restored,
          nextConversationId: targetId,
          nextElapsedMs: null,
          nextUpdatedAt: null,
          nextDetails: {
            conversationId: targetId,
            questionType: "document",
            sources: [],
          },
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to load conversation history.";
        setError(msg);
      } finally {
        setLoadingHistory(false);
      }
    },
    [
      conversations,
      documents,
      loadingHistory,
      onSelectDocument,
      syncActivity,
    ]
  );

  useEffect(() => {
    if (requestedConversation) {
      loadExistingConversation(requestedConversation);
      onConversationRequestHandled?.();
    }
  }, [
    requestedConversation,
    loadExistingConversation,
    onConversationRequestHandled,
  ]);

  function startNewChat() {
    const freshAgents = createFreshAgents();
    setMessages([]);
    setConversationId(null);
    setConversationTitle("New Workspace");
    setQuestion("");
    setError("");
    setVoiceError("");
    setAttachError("");
    setRenaming(false);
    setAgents(freshAgents);
    setLastExecutionMs(null);
    setLastUpdatedAt(null);
    setLatestQueryDetails(null);

    activeUtteranceRef.current = null;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);

    syncActivity({
      nextAgents: freshAgents,
      nextMessages: [],
      nextConversationId: null,
      nextElapsedMs: null,
      nextUpdatedAt: null,
      nextDetails: null,
    });
  }

  async function handleRenameSubmit(event) {
    event.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed || !conversationId || managingConv) return;

    setManagingConv(true);
    setError("");

    try {
      const updated = await updateConversation(conversationId, {
        title: trimmed,
      });
      setConversationTitle(updated.title || trimmed);
      setRenaming(false);
      await onRefreshConversations?.();
      onToast?.({
        variant: "success",
        title: "Conversation renamed",
        message: `Workspace updated to "${updated.title}".`,
        category: "query",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to rename conversation."
      );
    } finally {
      setManagingConv(false);
    }
  }

  async function handleConfirmConversationAction() {
    if (!conversationId || !confirmAction || managingConv) return;
    setManagingConv(true);
    setError("");

    try {
      if (confirmAction === "clear") {
        await clearConversationMessages(conversationId);
        setMessages([]);
        setLatestQueryDetails(null);
        syncActivity({ nextMessages: [], nextDetails: null });
        await onRefreshConversations?.();
        onToast?.({
          variant: "info",
          title: "Conversation cleared",
          message: "All messages were removed from this workspace.",
          category: "query",
        });
      } else if (confirmAction === "delete") {
        await deleteConversation(conversationId);
        startNewChat();
        await onRefreshConversations?.();
        onToast?.({
          variant: "info",
          title: "Conversation deleted",
          message: "Workspace and its messages were deleted.",
          category: "query",
        });
      }
      setConfirmAction(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to modify this conversation."
      );
    } finally {
      setManagingConv(false);
    }
  }

  function startVoiceInput() {
    setVoiceError("");

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceError(
        "Speech recognition is not supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => setListening(true);

    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setQuestion(transcript);
    };

    recognition.onerror = (event) => {
      setVoiceError(
        event.error === "not-allowed"
          ? "Microphone permission was denied. Allow microphone access in your browser."
          : `Speech recognition error: ${event.error}`
      );
      setListening(false);
    };

    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    recognition.start();
  }

  function speakAnswer(messageId, content) {
    if (!("speechSynthesis" in window)) {
      setVoiceError("Text-to-speech is not supported in this browser.");
      return;
    }

    if (speakingMessageId === messageId) {
      activeUtteranceRef.current = null;
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
      return;
    }

    setVoiceError("");

    const utterance = new SpeechSynthesisUtterance(content || "");
    utterance.lang = "en-IN";
    utterance.rate = 1;

    activeUtteranceRef.current = utterance;
    setSpeakingMessageId(messageId);

    utterance.onstart = () => {
      if (activeUtteranceRef.current === utterance) {
        setSpeakingMessageId(messageId);
      }
    };

    utterance.onend = () => {
      if (activeUtteranceRef.current === utterance) {
        activeUtteranceRef.current = null;
        setSpeakingMessageId(null);
      }
    };

    utterance.onerror = (event) => {
      if (activeUtteranceRef.current === utterance) {
        activeUtteranceRef.current = null;
        setSpeakingMessageId(null);

        if (
          event?.error &&
          event.error !== "interrupted" &&
          event.error !== "canceled"
        ) {
          setVoiceError(`Text-to-speech error: ${event.error}`);
        }
      }
    };

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  async function handleCopyAnswer(messageId, content) {
    try {
      await navigator.clipboard.writeText(content || "");
      setCopiedMessageId(messageId);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedMessageId(null);
      }, 2000);
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  async function handleQuickAttach(event) {
    const file = event.target.files?.[0];
    if (!file || attaching) return;

    const ext = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
    if (!SUPPORTED_FILE_EXTENSIONS.includes(ext)) {
      setAttachError(
        `Unsupported file format. Allowed: ${SUPPORTED_FILE_EXTENSIONS.join(", ")}`
      );
      event.target.value = "";
      return;
    }

    if (file.size === 0 || file.size > MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
      setAttachError(
        file.size === 0
          ? "Selected file is empty."
          : `File exceeds ${MAX_UPLOAD_SIZE_MB} MB limit.`
      );
      event.target.value = "";
      return;
    }

    setAttaching(true);
    setAttachProgress(0);
    setAttachError("");

    try {
      const result = await uploadDocument(file, {
        onProgress: (percent) => setAttachProgress(percent),
      });

      const uploadedDoc = {
        document_id: result.document_id,
        original_filename: result.original_filename || file.name,
        file_type: ext,
        size_bytes: file.size,
      };

      await onRefreshDocuments?.();
      onSelectDocument?.(uploadedDoc);
      onToast?.({
        variant: "success",
        title: "Document attached",
        message: `${uploadedDoc.original_filename} is indexed and selected.`,
        category: "document",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to attach document.";
      setAttachError(msg);
      onToast?.({
        variant: "error",
        title: "Attachment failed",
        message: msg,
        category: "document",
      });
    } finally {
      setAttaching(false);
      setAttachProgress(0);
      event.target.value = "";
    }
  }

  const submitQuestion = useCallback(
    async (rawText) => {
      const text = (rawText || "").trim();
      if (!text || loading || loadingHistory) return;

      const documentAtSubmission = selectedDocument
        ? { ...selectedDocument }
        : null;
      const documentId = documentAtSubmission?.document_id || null;

      setQuestion("");
      setError("");
      setVoiceError("");
      setAttachError("");

      const userMsg = {
        id: createMessageId(),
        role: "user",
        content: text,
        selectedDocument: documentAtSubmission
          ? getDocumentName(documentAtSubmission)
          : null,
      };

      const nextWithUser = [...messages, userMsg];
      setMessages(nextWithUser);

      if (!conversationId && conversationTitle === "New Workspace") {
        setConversationTitle(
          text.length > 52 ? `${text.slice(0, 52)}...` : text
        );
      }

      const runningAgents = {
        ...createFreshAgents(),
        query_understanding: {
          ...INITIAL_AGENTS.query_understanding,
          status: "running",
        },
      };
      setAgents(runningAgents);
      setLoading(true);

      const startTime = performance.now();

      try {
        const result = await askQuestion(text, conversationId, documentId);
        const elapsed = performance.now() - startTime;
        const updatedTimestamp = new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });

        queriesCountRef.current += 1;

        const nextConversationId = result.conversation_id || conversationId;
        if (result.conversation_id) {
          setConversationId(result.conversation_id);
        }

        const nextAgents = createFreshAgents();
        if (result.agents) {
          Object.entries(result.agents).forEach(([key, agent]) => {
            if (nextAgents[key]) {
              nextAgents[key] = {
                ...nextAgents[key],
                ...agent,
              };
            }
          });
        }

        const assistantMsg = {
          id: createMessageId(),
          role: "assistant",
          content: result.answer || "No answer was returned.",
          sources: result.sources || [],
          confidence: result.confidence,
          questionType: result.question_type || "document",
          datasetFilename: result.dataset_filename || null,
          rowsAnalyzed: result.rows_analyzed ?? null,
          needsClarification: result.needs_clarification || false,
          selectedDocument: documentAtSubmission
            ? getDocumentName(documentAtSubmission)
            : null,
        };

        const nextMessages = [...nextWithUser, assistantMsg];
        const details = {
          conversationId: nextConversationId,
          questionType: assistantMsg.questionType,
          confidence: assistantMsg.confidence,
          datasetFilename: assistantMsg.datasetFilename,
          rowsAnalyzed: assistantMsg.rowsAnalyzed,
          sources: assistantMsg.sources,
          selectedDocumentName: assistantMsg.selectedDocument,
        };

        setAgents(nextAgents);
        setLastExecutionMs(elapsed);
        setLastUpdatedAt(updatedTimestamp);
        setLatestQueryDetails(details);
        setMessages(nextMessages);

        await onRefreshConversations?.();

        syncActivity({
          nextAgents,
          nextMessages,
          nextConversationId,
          nextElapsedMs: elapsed,
          nextUpdatedAt: updatedTimestamp,
          nextDetails: details,
        });

        onToast?.({
          variant: "success",
          title: "Response ready",
          message: "Query completed cleanly.",
          category: "query",
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to contact the query service.";
        setError(msg);

        const erroredAgents = {
          ...createFreshAgents(),
          response_generation: {
            ...INITIAL_AGENTS.response_generation,
            status: "error",
          },
        };
        setAgents(erroredAgents);
        syncActivity({
          nextAgents: erroredAgents,
          nextMessages: nextWithUser,
        });
        onToast?.({
          variant: "error",
          title: "Query failed",
          message: msg,
          category: "query",
        });
      } finally {
        setLoading(false);
      }
    },
    [
      conversationId,
      conversationTitle,
      loading,
      loadingHistory,
      messages,
      onRefreshConversations,
      onToast,
      selectedDocument,
      syncActivity,
    ]
  );

  useEffect(() => {
    if (pendingPrompt?.text && !loading && !loadingHistory) {
      const promptToRun = pendingPrompt.text;
      onPendingPromptHandled?.();
      submitQuestion(promptToRun);
    }
  }, [
    pendingPrompt,
    loading,
    loadingHistory,
    onPendingPromptHandled,
    submitQuestion,
  ]);

  function handleSubmit(event) {
    event.preventDefault();
    submitQuestion(question);
  }

  const completedAgentCount = Object.values(agents).filter((agent) =>
    ["completed", "completed_no_history"].includes(agent?.status)
  ).length;
  const runningAgentCount = Object.values(agents).filter(
    (agent) => agent?.status === "running"
  ).length;
  const failedAgentCount = Object.values(agents).filter(
    (agent) => agent?.status === "error"
  ).length;
  const totalAgentCount = Object.keys(agents).length;
  const elapsedLabel = formatElapsedMs(lastExecutionMs);

  const pipelineSummaryLabel =
    failedAgentCount > 0
      ? `${failedAgentCount} failed · ${completedAgentCount}/${totalAgentCount} done`
      : runningAgentCount > 0
        ? `${runningAgentCount} active · ${completedAgentCount}/${totalAgentCount} done`
        : completedAgentCount > 0
          ? `${completedAgentCount}/${totalAgentCount} completed`
          : `${totalAgentCount} configured · Idle`;

  return (
    <section className="chat-window" aria-label="Chat workspace">
      {/* Header with Conversation Switcher, Rename/Clear/Delete, Document Scope & New Chat */}
      <header className="chat-header">
        <div className="chat-header-title-block">
          {renaming ? (
            <form onSubmit={handleRenameSubmit} className="chat-rename-form">
              <input
                type="text"
                value={renameDraft}
                onChange={(event) => setRenameDraft(event.target.value)}
                minLength={1}
                maxLength={120}
                required
                aria-label="Conversation title"
                disabled={managingConv}
                autoFocus
              />
              <button
                type="submit"
                className="btn-primary-sm"
                disabled={managingConv || !renameDraft.trim()}
              >
                Save
              </button>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setRenaming(false)}
                disabled={managingConv}
              >
                Cancel
              </button>
            </form>
          ) : (
            <h2 title={conversationTitle}>{conversationTitle}</h2>
          )}

          <div className="chat-scope-controls">
            {conversations.length > 0 && (
              <label className="chat-scope-select-wrap">
                <span className="visually-hidden">Switch conversation</span>
                <select
                  className="chat-scope-select"
                  value={conversationId || ""}
                  disabled={loadingHistory || loading}
                  onChange={(event) => {
                    const targetId = event.target.value;
                    if (!targetId) {
                      startNewChat();
                    } else {
                      loadExistingConversation(targetId);
                    }
                  }}
                >
                  <option value="">Active session / New</option>
                  {conversations.map((conv) => (
                    <option
                      key={conv.conversation_id}
                      value={conv.conversation_id}
                    >
                      {conv.title} ({conv.message_count || 0})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {Array.isArray(documents) &&
            documents.length > 0 &&
            typeof onSelectDocument === "function" ? (
              <label className="chat-scope-select-wrap">
                <span className="visually-hidden">Document scope</span>
                <select
                  className="chat-scope-select"
                  value={selectedDocument?.document_id || ""}
                  onChange={(event) => {
                    const id = event.target.value;
                    if (!id) {
                      onSelectDocument(null);
                      return;
                    }
                    const found = documents.find((d) => d.document_id === id);
                    onSelectDocument(found || null);
                  }}
                >
                  <option value="">All documents ({documents.length})</option>
                  {documents.map((doc) => (
                    <option key={doc.document_id} value={doc.document_id}>
                      Scoped: {getDocumentName(doc)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="chat-welcome">
                {selectedDocument
                  ? `Searching: ${getDocumentName(selectedDocument)}`
                  : "Searching across all documents"}
              </p>
            )}
          </div>
        </div>

        <div className="chat-header-actions">
          {conversationId && !renaming && (
            <>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => {
                  setRenameDraft(conversationTitle);
                  setRenaming(true);
                }}
                title="Rename conversation"
                aria-label="Rename conversation"
              >
                <EditIcon size={13} />
              </button>

              {messages.length > 0 && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setConfirmAction("clear")}
                  title="Clear messages"
                >
                  Clear
                </button>
              )}

              <button
                type="button"
                className="btn-ghost-sm danger"
                onClick={() => setConfirmAction("delete")}
                title="Delete conversation"
                aria-label="Delete conversation"
              >
                <TrashIcon size={13} />
                <span>Delete</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="btn-secondary chat-header-new-btn"
            onClick={startNewChat}
          >
            <PlusIcon size={15} />
            <span>New chat</span>
          </button>
        </div>
      </header>

      {/* Collapsible Compact Pipeline Bar */}
      <div className="chat-agent-strip">
        <button
          type="button"
          className="chat-agent-strip-toggle"
          onClick={() => setShowInlineAgents((prev) => !prev)}
          aria-expanded={showInlineAgents}
        >
          <span className="chat-agent-strip-left">
            <ActivityIcon size={14} />
            <strong>Agent Pipeline</strong>
            <span className="chat-agent-count">{pipelineSummaryLabel}</span>
            {elapsedLabel && (
              <span className="chat-agent-time">· {elapsedLabel}</span>
            )}
          </span>
          <ChevronDownIcon
            size={15}
            className={`chevron-toggle ${showInlineAgents ? "rotated" : ""}`}
          />
        </button>

        {showInlineAgents && (
          <div className="chat-agent-drawer">
            <AgentMonitor
              agents={agents}
              compact={false}
              lastExecutionMs={lastExecutionMs}
              lastUpdatedAt={lastUpdatedAt}
            />
          </div>
        )}
      </div>

      {/* Messages Feed */}
      <div className="chat-messages" aria-live="polite">
        {loadingHistory ? (
          <div className="skeleton-list" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : (
          messages.length === 0 && (
            <div className="chat-empty">
              <div className="chat-empty-icon" aria-hidden="true">
                <SparklesIcon size={22} />
              </div>

              <p className="chat-empty-eyebrow">IntelliQuery Assistant</p>

              <h3>What would you like to know?</h3>

              <p>
                Ask document-grounded questions with citations, analyze CSV
                datasets using exact pandas calculations, or inspect agent traces.
              </p>

              <div className="chat-suggestions">
                {SUGGESTED_PROMPTS.map((item) => {
                  const { Icon } = item;

                  return (
                    <button
                      type="button"
                      className="chat-suggestion-card"
                      key={item.title}
                      onClick={() => setQuestion(item.prompt)}
                    >
                      <span className="chat-suggestion-icon" aria-hidden="true">
                        <Icon size={16} />
                      </span>

                      <strong>{item.title}</strong>
                      <span>{item.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )}

        {messages.map((message, index) => {
          const messageId = message.id || `${index}-${message.role}`;
          const isSpeaking = speakingMessageId === messageId;
          const isCopied = copiedMessageId === messageId;

          return (
            <article
              className={`chat-message ${message.role}`}
              key={messageId}
            >
              <div className="message-header-row">
                <div className="message-role">
                  {message.role === "user" ? (
                    <UserAvatar
                      user={user}
                      avatarUrl={avatarUrl}
                      size="xs"
                      decorative
                    />
                  ) : (
                    <span className="message-avatar" aria-hidden="true">
                      <SparklesIcon size={13} />
                    </span>
                  )}
                  <span>
                    {message.role === "user"
                      ? user?.name?.trim() || "You"
                      : "IntelliQuery"}
                  </span>
                </div>

                {message.selectedDocument && (
                  <span className="message-doc-tag">
                    {message.selectedDocument}
                  </span>
                )}
              </div>

              <div className="message-content">
                {message.role === "assistant" ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {message.content || ""}
                  </ReactMarkdown>
                ) : (
                  message.content
                )}
              </div>

              {message.role === "assistant" &&
                message.questionType === "structured_data" && (
                  <div className="message-analysis">
                    <p className="message-analysis-status">
                      <span className="status-indicator" />
                      Structured analysis completed
                    </p>

                    {message.datasetFilename && (
                      <p className="message-analysis-detail">
                        <strong>Dataset:</strong> {message.datasetFilename}
                      </p>
                    )}

                    {typeof message.rowsAnalyzed === "number" && (
                      <p className="message-analysis-detail">
                        <strong>Rows analyzed:</strong>{" "}
                        {message.rowsAnalyzed.toLocaleString("en-IN")}
                      </p>
                    )}
                  </div>
                )}

              {message.role === "assistant" &&
                message.questionType !== "structured_data" &&
                typeof message.confidence === "number" && (
                  <p className="message-confidence">
                    Retrieval confidence: {(message.confidence * 100).toFixed(1)}%
                  </p>
                )}

              {message.role === "assistant" &&
                message.sources?.length > 0 && (
                  <details className="message-sources">
                    <summary>
                      Sources ({message.sources.length})
                    </summary>

                    <ul>
                      {message.sources.map((source, sourceIndex) => (
                        <li
                          key={
                            source.citation ||
                            `${source.source}-${source.chunk_id}-${sourceIndex}`
                          }
                        >
                          <span className="citation-chip">
                            {source.citation || `S${sourceIndex + 1}`}
                          </span>{" "}
                          <strong>{source.source || "Unknown document"}</strong>
                          {source.chunk_id !== undefined && (
                            <span className="source-chunk-ref">
                              {" "}
                              — Chunk {source.chunk_id}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

              {message.role === "assistant" && (
                <div className="message-actions">
                  <button
                    type="button"
                    onClick={() => handleCopyAnswer(messageId, message.content)}
                    aria-label="Copy response"
                  >
                    {isCopied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                    <span>{isCopied ? "Copied" : "Copy"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => speakAnswer(messageId, message.content)}
                    aria-label={
                      isSpeaking
                        ? "Stop audio for this answer"
                        : "Listen to this answer"
                    }
                  >
                    {isSpeaking ? (
                      <>
                        <StopIcon size={13} />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <VolumeIcon size={13} />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </article>
          );
        })}

        {loading && (
          <div className="chat-loading" role="status">
            <span className="chat-loading-indicator" />
            <span>
              IntelliQuery is analyzing and retrieving grounded answers...
            </span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}

      {voiceError && (
        <p className="chat-error" role="alert">
          {voiceError}
        </p>
      )}

      {attachError && (
        <p className="chat-error" role="alert">
          {attachError}
        </p>
      )}

      {/* Composer */}
      <form className="chat-input-form" onSubmit={handleSubmit}>
        <input
          ref={attachInputRef}
          type="file"
          accept={SUPPORTED_FILE_EXTENSIONS.join(",")}
          className="visually-hidden"
          onChange={handleQuickAttach}
          aria-label="Attach document"
        />

        <label htmlFor="chat-question-input" className="visually-hidden">
          Your question
        </label>
        <textarea
          id="chat-question-input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (event.isComposing || event.keyCode === 229) {
                return;
              }
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={
            selectedDocument
              ? `Ask about ${getDocumentName(selectedDocument)}...`
              : "Message IntelliQuery..."
          }
          rows={2}
          disabled={loading || loadingHistory}
        />

        <div className="chat-composer-actions">
          <div className="chat-composer-left">
            <button
              type="button"
              className="chat-tool-button"
              onClick={() => attachInputRef.current?.click()}
              disabled={loading || attaching}
              title="Attach and index a document"
            >
              <PaperclipIcon size={14} />
              <span>
                {attaching ? `Uploading ${attachProgress}%` : "Attach"}
              </span>
            </button>

            <span className="chat-keyboard-hint">
              Enter to send · Shift + Enter for newline
            </span>
          </div>

          <div className="chat-composer-buttons">
            <button
              type="button"
              className={`chat-voice-button ${listening ? "active" : ""}`}
              onClick={startVoiceInput}
              disabled={loading}
              aria-label={
                listening ? "Stop voice input" : "Speak your question"
              }
            >
              {listening ? (
                <>
                  <StopIcon size={14} />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <MicIcon size={14} />
                  <span>Speak</span>
                </>
              )}
            </button>

            <button
              type="submit"
              className="chat-send-button"
              disabled={loading || loadingHistory || !question.trim()}
            >
              <span>{loading ? "Generating..." : "Send"}</span>
              <SendIcon size={14} />
            </button>
          </div>
        </div>
      </form>

      <p className="chat-disclaimer">
        Responses are generated using document retrieval or structured data
        analysis. Verify important details against the cited sources.
      </p>

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction === "delete"
            ? "Delete conversation?"
            : "Clear conversation messages?"
        }
        message={
          confirmAction === "delete"
            ? `Permanently delete "${conversationTitle}" and all stored messages inside it?`
            : `Remove all messages inside "${conversationTitle}" while keeping the workspace?`
        }
        confirmLabel={
          confirmAction === "delete" ? "Delete conversation" : "Clear messages"
        }
        loading={managingConv}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmConversationAction}
      />
    </section>
  );
}
