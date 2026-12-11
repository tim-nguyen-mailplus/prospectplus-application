"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useSpeechInput } from "@/hooks/use-speech-input";
import { AskSidebar } from "@/components/ask/ask-sidebar";
import { AskTrainingDialog } from "@/components/ask/ask-training-dialog";
import { ResultsView } from "@/components/ask/results-view";
import { TerminologyPanel } from "@/components/ask/terminology-panel";
import { AskQueryCoach, LiveQueryHintBar } from "@/components/ask/ask-query-coach";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Mic,
  MicOff,
  Sparkles,
  Loader2,
  MessageSquare,
  GraduationCap,
  Send,
  Flame,
  Receipt,
  Package,
  BarChart3,
  AlertCircle,
  Database,
  Building2,
  ShieldCheck,
  MapPin,
  ArrowLeftRight,
  BookOpen,
  Play
} from "lucide-react";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/use-permissions";
import { AskChatMessage, AskChatSession, UserAiTrainingConfig } from "@/lib/ask/query-spec";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";

const LAUNCHPAD_CATEGORIES = [
  {
    title: "Pipeline & Leads",
    collection: "leads",
    icon: Flame,
    description: "Query prospects, Account Manager stage breakdowns, AI scores, and buckets",
    queries: [
      "Show leads per account manager based on quote sent, in trial, and signed this month",
      "Show leads per account manager based on quote sent, in trial, and signed last month",
      "Show my hot leads",
      "Count leads by customerStatus"
    ]
  },
  {
    title: "LPO+ Licensee Network",
    collection: "lpo_leads",
    icon: Building2,
    description: "Track Australia Post LPO+ conversions, tiers, and partner links",
    queries: [
      "Count lpo_leads by status",
      "Show converted LPO+ leads in NSW",
      "Count lpo_leads by lpoTier"
    ]
  },
  {
    title: "Customer Success & Retention",
    collection: "cs_requests",
    icon: ShieldCheck,
    description: "Inspect service changes, cancellation themes, and saved MRR",
    queries: [
      "Show pending cs_requests",
      "Count cancellations by cancellationTheme",
      "Sum of savedMRR in cs_requests by status"
    ]
  },
  {
    title: "Invoices & Multi-Site Billing",
    collection: "invoices",
    icon: Receipt,
    description: "Analyze customer invoices, service rates, fuel surcharges (FS), and child sites",
    queries: [
      "Count invoices by invoiceStatus for this year",
      "Show invoices from last 3 months",
      "Show active services"
    ]
  },
  {
    title: "Franchisee Payouts & Territories",
    collection: "franchisee_bills",
    icon: MapPin,
    description: "Track franchisee bills, commissions, territories, and credit memos",
    queries: [
      "Count franchisee_bills by status",
      "Show franchisees with mpExpressActivated",
      "Show customer_credit_memos from last month"
    ]
  },
  {
    title: "Packages & CS Tickets",
    collection: "tickets",
    icon: Package,
    description: "Search barcode tracking scans, delivery statuses, and support cases",
    queries: [
      "Count tickets by enquiryType",
      "Show open tickets with high priority",
      "Show packages delivered today"
    ]
  }
];

const QUICK_STARTERS = [
  {
    label: "AM Stage Breakdown",
    query: "Show leads per account manager based on quote sent, in trial, and signed this month",
    Icon: BarChart3
  },
  { label: "Hot Leads", query: "Show my hot leads", Icon: Flame },
  { label: "Status Breakdown", query: "Count leads by customerStatus", Icon: BarChart3 },
  { label: "LPO+ Pipeline", query: "Count lpo_leads by status", Icon: Building2 },
  { label: "CS Requests", query: "Show pending cs_requests", Icon: ShieldCheck },
  { label: "Invoices Last Month", query: "Show invoices from last month", Icon: Receipt },
  { label: "Bucket Movements", query: "Show bucket history this week", Icon: ArrowLeftRight }
];

export function AskClient() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { isListening, start, stop, transcript, isSupported } = useSpeechInput();

  // Chat Sessions & Active State
  const [chats, setChats] = useState<AskChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AskChatMessage[]>([]);

  // Input & Query State
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [schemaGuideOpen, setSchemaGuideOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // User Training & Dialogs
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [trainingInitialTab, setTrainingInitialTab] = useState<"instructions" | "vocabulary" | "bookmarks" | "corrections">("instructions");
  const [trainingPrefillQuestion, setTrainingPrefillQuestion] = useState("");
  const [trainingFailedSpec, setTrainingFailedSpec] = useState<any>(null);
  const [trainingConfig, setTrainingConfig] = useState<UserAiTrainingConfig | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { canView } = usePermissions();
  const isAllowed = !!user && canView('askProspectPlus');

  // Auto-scroll to bottom of chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Voice transcript synchronization
  useEffect(() => {
    if (transcript) {
      setQuestion((prev) => (prev ? prev + " " + transcript : transcript));
    }
  }, [transcript]);

  // Initial load: Fetch chat list and training config
  useEffect(() => {
    if (user && isAllowed) {
      loadChats();
      loadTrainingConfig();
    }
  }, [user, isAllowed]);

  const loadChats = async () => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask/chats", {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        const chatList: AskChatSession[] = data.chats || [];
        setChats(chatList);

        if (chatList.length > 0 && !activeChatId) {
          selectChat(chatList[0].id);
        } else if (chatList.length === 0) {
          startNewChat();
        }
      }
    } catch (err) {
      console.error("Failed to load chats:", err);
    }
  };

  const loadTrainingConfig = async () => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask/training", {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      if (res.ok) {
        const data: UserAiTrainingConfig = await res.json();
        setTrainingConfig(data);
      }
    } catch (err) {
      console.error("Failed to load training config:", err);
    }
  };

  const selectChat = async (chatId: string) => {
    setActiveChatId(chatId);
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/ask/chats?chatId=${chatId}`, {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      if (res.ok) {
        const data: AskChatSession = await res.json();
        setMessages(data.messages || []);
      }
    } catch (err) {
      console.error("Failed to fetch chat details:", err);
    }
  };

  const startNewChat = () => {
    const newId = Math.random().toString(36).substring(2, 9);
    const initialMsg: AskChatMessage = {
      id: "welcome",
      sender: "bot",
      timestamp: new Date().toISOString(),
      text: "Welcome to Ask Prospect+. Ask natural-language questions across 51 live collections including leads, companies, multi-site invoices, service rates, fuel surcharges, LPO+, CS requests, and franchisee territories."
    };

    setActiveChatId(newId);
    setMessages([initialMsg]);
  };

  const saveChatToFirestore = async (chatId: string, updatedMessages: AskChatMessage[], title?: string) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/ask/chats", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          id: chatId,
          title,
          messages: updatedMessages
        })
      });
      loadChats();
    } catch (err) {
      console.warn("Failed to save chat to Firestore:", err);
    }
  };

  const handleDeleteChat = async (chatId: string) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      await fetch(`/api/ask/chats?chatId=${chatId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` }
      });
      toast.success("Conversation deleted");
      const remaining = chats.filter((c) => c.id !== chatId);
      setChats(remaining);
      if (activeChatId === chatId) {
        if (remaining.length > 0) {
          selectChat(remaining[0].id);
        } else {
          startNewChat();
        }
      }
    } catch {
      toast.error("Failed to delete conversation");
    }
  };

  const handleRenameChat = async (chatId: string, newTitle: string) => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/ask/chats", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ id: chatId, title: newTitle })
      });
      toast.success("Conversation renamed");
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: newTitle } : c)));
    } catch {
      toast.error("Failed to rename conversation");
    }
  };

  const handleAsk = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || loading) return;
    if (!user) {
      toast.error("Please login to use Ask Prospect+");
      return;
    }

    const currentChatId = activeChatId || Math.random().toString(36).substring(2, 9);
    if (!activeChatId) setActiveChatId(currentChatId);

    const userMessage: AskChatMessage = {
      id: Math.random().toString(),
      sender: "user",
      timestamp: new Date().toISOString(),
      text: trimmed
    };

    const lastBotMsg = [...messages].reverse().find((m) => m.sender === "bot" && m.result?.spec);
    const previousSpec = lastBotMsg?.result?.spec || null;

    const conversationHistory = messages.map((m) => ({
      sender: m.sender,
      text: m.text,
      humanSummary: m.result?.humanSummary
    }));

    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setQuestion("");
    setLoading(true);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          question: trimmed,
          conversationHistory,
          previousSpec
        })
      });

      const data = await res.json();

      let botMessage: AskChatMessage;
      if (!res.ok || data.error) {
        botMessage = {
          id: Math.random().toString(),
          sender: "bot",
          timestamp: new Date().toISOString(),
          error: data.error || "I could not process this question.",
          searchDiagnostic: data.searchDiagnostic,
          suggestions: data.suggestions || [
            "Show my hot leads",
            "Count leads by customerStatus",
            "Show LPO+ leads in NSW"
          ]
        };
      } else {
        botMessage = {
          id: Math.random().toString(),
          sender: "bot",
          timestamp: new Date().toISOString(),
          text: data.humanSummary,
          result: data
        };
      }

      const finalMessages = [...newMessages, botMessage];
      setMessages(finalMessages);

      const chatTitle =
        messages.length <= 1 ? (trimmed.length > 36 ? trimmed.slice(0, 36) + "..." : trimmed) : undefined;
      saveChatToFirestore(currentChatId, finalMessages, chatTitle);
    } catch (err: any) {
      console.error("Ask query error:", err);
      const errorMsg: AskChatMessage = {
        id: Math.random().toString(),
        sender: "bot",
        timestamp: new Date().toISOString(),
        error: err.message || "An unexpected error occurred while querying the database.",
        suggestions: ["Show my hot leads", "Count leads by customerStatus"]
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleMorningBriefing = () => {
    handleAsk("Count leads entered this week by customerStatus");
  };

  const openTrainingModal = (
    tab: "instructions" | "vocabulary" | "bookmarks" | "corrections" = "instructions",
    prefillQ: string = "",
    failedSpec: any = null
  ) => {
    setTrainingInitialTab(tab);
    setTrainingPrefillQuestion(prefillQ);
    setTrainingFailedSpec(failedSpec);
    setTrainingOpen(true);
  };

  const toggleMic = () => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  };

  if (!isAllowed) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100vh-65px)] bg-[#d0dfcd] text-center p-6 gap-4">
        <AccessDenied />
      </div>
    );
  }

  const isFreshConversation = messages.length <= 1;

  return (
    <div className="min-h-[calc(100vh-65px)] bg-[#d0dfcd] text-foreground px-4 sm:px-6 lg:px-8 py-5 flex flex-col gap-5">
      <div className="max-w-[1600px] w-full mx-auto flex flex-col gap-5 flex-1 min-h-0">
        {/* Standard Application PageHeader */}
        <PageHeader
          title="Ask Prospect+"
          description="Ask questions in plain English across 60 live CRM, billing, and operations collections."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleMorningBriefing}
                className="text-xs h-9 bg-white border-slate-200/90 text-amber-900 hover:bg-amber-50 gap-1.5 font-medium shadow-2xs cursor-pointer"
              >
                <Flame className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                <span className="hidden sm:inline">Weekly Pipeline Briefing</span>
                <span className="sm:hidden">Briefing</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openTrainingModal("instructions")}
                className="text-xs h-9 gap-1.5 bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50 font-medium shadow-2xs cursor-pointer"
              >
                <GraduationCap className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                <span className="hidden sm:inline">Teach AI</span>
              </Button>

              <Button
                type="button"
                variant={coachOpen ? "default" : "outline"}
                size="sm"
                onClick={() => setCoachOpen(!coachOpen)}
                className={`text-xs h-9 gap-1.5 font-medium shadow-2xs cursor-pointer ${
                  coachOpen
                    ? "bg-[#095c7b] hover:bg-[#07475f] text-white"
                    : "bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">How to Ask</span>
              </Button>

              <Button
                type="button"
                variant={schemaGuideOpen ? "default" : "outline"}
                size="sm"
                onClick={() => setSchemaGuideOpen(!schemaGuideOpen)}
                className={`text-xs h-9 gap-1.5 font-medium shadow-2xs cursor-pointer ${
                  schemaGuideOpen
                    ? "bg-[#095c7b] hover:bg-[#07475f] text-white"
                    : "bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Schema & Prompts</span>
              </Button>
            </>
          }
        />

        {/* Natural-Flowing Page Workspace on #d0dfcd Canvas */}
        <div className="flex-1 flex flex-col lg:flex-row items-start gap-5">
          {/* 1. Left Multi-Chat Sidebar */}
          <div className="w-full lg:w-auto lg:sticky lg:top-4 lg:max-h-[calc(100vh-110px)] rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden flex shrink-0">
            <AskSidebar
              chats={chats}
              activeChatId={activeChatId}
              onSelectChat={selectChat}
              onNewChat={startNewChat}
              onDeleteChat={handleDeleteChat}
              onRenameChat={handleRenameChat}
              onOpenTraining={() => openTrainingModal("instructions")}
              bookmarks={trainingConfig?.bookmarkedQueries || []}
              onSelectBookmark={(query) => handleAsk(query)}
              isCollapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
            />
          </div>

          {/* 2. Main Conversational Stream Directly on #d0dfcd Canvas */}
          <div className="flex-1 min-w-0 w-full flex flex-col gap-5">
            {/* Message Stream + Launchpad */}
            <div className="flex flex-col gap-5">
              {!isFreshConversation && messages.map((msg, msgIdx) => {
            // Find the user question that preceded this bot message for "Correct AI"
            const precedingUserQuestion =
              msg.sender === "bot" && msgIdx > 0 && messages[msgIdx - 1]?.sender === "user"
                ? messages[msgIdx - 1].text
                : undefined;

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${
                  msg.sender === "user" ? "items-end" : "items-start"
                } max-w-5xl mx-auto w-full`}
              >
                {/* Message Header */}
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 font-medium px-1">
                  {msg.sender === "user" ? (
                    <span>You</span>
                  ) : (
                    <span className="flex items-center gap-1 font-bold text-[#095c7b]">
                      <Sparkles className="h-3 w-3" aria-hidden="true" /> Ask Prospect+
                    </span>
                  )}
                  <span>
                    • {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>

                {/* Message Content Bubble */}
                {msg.sender === "user" ? (
                  <div className="bg-gradient-to-r from-[#095c7b] to-[#07475f] text-white px-4 py-3 rounded-2xl rounded-tr-none text-sm leading-relaxed shadow-xs max-w-xl font-medium">
                    {msg.text}
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-none p-4 sm:p-5 shadow-xs w-full flex flex-col gap-3.5">
                    {/* Natural Language Summary Text */}
                    {msg.text && (
                      <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                        {msg.text}
                      </div>
                    )}

                    {/* Error Notification + Teach AI CTA */}
                    {msg.error && (
                      <div className="p-3.5 bg-rose-50/90 border border-rose-200 rounded-xl text-xs text-rose-900 flex flex-col gap-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                            <div>{msg.error}</div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openTrainingModal("corrections", precedingUserQuestion || "", msg.searchDiagnostic)}
                            className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-7 px-2.5 gap-1 font-semibold shrink-0 cursor-pointer"
                          >
                            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                            Teach AI What This Means
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Suggestions if Error or Empty */}
                    {msg.suggestions && msg.suggestions.length > 0 && (
                      <div className="flex flex-col gap-1.5 pt-1">
                        <span className="text-[11px] text-slate-500 font-semibold">Suggested queries:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.suggestions.map((sug, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => handleAsk(sug)}
                              className="text-xs bg-slate-50 hover:bg-[#095c7b]/10 text-slate-700 hover:text-[#095c7b] border border-slate-200 px-3 py-1 rounded-full font-medium transition cursor-pointer"
                            >
                              {sug} &rarr;
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Interactive Results View (Charts, Tables, Actions) */}
                    {msg.result && (
                      <ResultsView
                        collection={msg.result.spec?.collection || "leads"}
                        intent={msg.result.spec?.intent || "list"}
                        rows={msg.result.rows}
                        columns={msg.result.columns}
                        value={msg.result.value}
                        chartType={msg.result.chartType}
                        humanSummary={msg.result.humanSummary}
                        insights={msg.result.insights}
                        invoiceSummary={msg.result.invoiceSummary}
                        toolResult={msg.result.toolResult}
                        pendingAction={msg.result.pendingAction}
                        spec={msg.result.spec}
                        questionText={precedingUserQuestion}
                        suggestedFollowUps={msg.result.suggestedFollowUps}
                        searchDiagnostic={msg.result.searchDiagnostic}
                        onFollowUpClick={(prompt) => handleAsk(prompt)}
                        onTeachAiClick={(qText, failedSpec) => openTrainingModal("corrections", qText, failedSpec)}
                        userName={user.displayName || user.email || "Prospect+ User"}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {(isFreshConversation || coachOpen) && !loading && (
            <div className="max-w-5xl mx-auto w-full flex flex-col gap-3 pt-1">
              <AskQueryCoach
                onSelectTemplate={(template, autoRun) => {
                  setCoachOpen(false);
                  if (autoRun) {
                    handleAsk(template);
                  } else {
                    setQuestion(template);
                    setTimeout(() => inputRef.current?.focus(), 0);
                  }
                }}
              />
            </div>
          )}

          {/* Database Intelligence Launchpad on New Conversations */}
          {isFreshConversation && !loading && (
            <div className="max-w-5xl mx-auto w-full flex flex-col gap-3 pt-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[#1A3D33] flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                  Explore Trained Database Collections
                </span>
                <button
                  type="button"
                  onClick={() => setSchemaGuideOpen(true)}
                  className="text-xs font-semibold text-[#095c7b] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  View all 60 collections & enums &rarr;
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {LAUNCHPAD_CATEGORIES.map((cat) => {
                  const IconComp = cat.icon;
                  return (
                    <div
                      key={cat.title}
                      className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-xs flex flex-col gap-3 hover:border-[#095c7b]/40 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                            <IconComp className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div>
                            <h3 className="text-xs font-bold text-slate-900 leading-snug">{cat.title}</h3>
                            <p className="text-[11px] text-slate-500 leading-tight mt-0.5">{cat.description}</p>
                          </div>
                        </div>
                        <code className="text-[10px] font-mono font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">
                          {cat.collection}
                        </code>
                      </div>

                      <div className="flex flex-col gap-1.5 mt-auto pt-1 border-t border-slate-100">
                        {cat.queries.map((q, qIdx) => (
                          <button
                            key={qIdx}
                            type="button"
                            onClick={() => handleAsk(q)}
                            className="text-left text-xs px-2.5 py-1.5 rounded-lg bg-slate-50/90 hover:bg-[#095c7b]/8 text-slate-700 hover:text-[#095c7b] border border-slate-200/70 hover:border-[#095c7b]/25 transition flex items-center gap-2 group cursor-pointer font-medium"
                          >
                            <Play className="h-3 w-3 text-[#095c7b] shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                            <span className="truncate">{q}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Loading Animation Bubble */}
          {loading && (
            <div className="flex flex-col gap-1.5 items-start max-w-5xl mx-auto w-full">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-600 px-1">
                <span className="flex items-center gap-1 font-bold text-[#095c7b]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" /> Ask Prospect+
                </span>
                <span>• Executing query...</span>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-none p-4 shadow-xs flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-[#095c7b]" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-700">
                  Translating natural language, querying Firestore collections, and computing analytics...
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Sticky Bottom Input Dock */}
        <div className="sticky bottom-3 z-20 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-md">
          <div className="max-w-5xl mx-auto w-full flex flex-col gap-2">
            {/* Quick Starter Pills */}
            <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {QUICK_STARTERS.map((chip, idx) => {
                const ChipIcon = chip.Icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAsk(chip.query)}
                    className="text-xs whitespace-nowrap bg-slate-50 hover:bg-[#095c7b]/10 text-slate-700 hover:text-[#095c7b] border border-slate-200 hover:border-[#095c7b]/30 px-2.5 py-1 rounded-full font-medium transition flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer"
                  >
                    <ChipIcon className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Live Phrasing Hints */}
            <LiveQueryHintBar
              draft={question}
              onApplyHint={(addition) => {
                setQuestion((prev) => `${prev.trimEnd()}${addition}`);
                setTimeout(() => inputRef.current?.focus(), 0);
              }}
            />

            {/* Input Box */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  ref={inputRef}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask anything about leads, LPO+, CS requests, invoices, packages, tickets, or territories..."
                  className="bg-slate-50/70 border-slate-200 text-slate-900 placeholder:text-slate-400 pr-10 focus-visible:ring-[#095c7b] focus-visible:bg-white h-10 text-sm"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleAsk(question);
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={toggleMic}
                  aria-label={isListening ? "Stop voice input" : "Start voice input"}
                  className={`absolute right-3 top-1/2 -translate-y-1/2 transition cursor-pointer ${
                    !isSupported
                      ? "text-slate-300 cursor-not-allowed"
                      : isListening
                      ? "text-rose-500 animate-pulse"
                      : "text-slate-400 hover:text-slate-700"
                  }`}
                  title={
                    isSupported
                      ? isListening
                        ? "Stop listening"
                        : "Start voice input"
                      : "Voice input not supported in this browser"
                  }
                  disabled={!isSupported}
                >
                  {isListening ? (
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <Button
                type="button"
                onClick={() => handleAsk(question)}
                disabled={loading || !question.trim()}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white h-10 px-5 flex items-center gap-1.5 shadow-xs font-semibold cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
                Send
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Right Collapsible Schema & Prompt Guide */}
      {schemaGuideOpen && (
        <div className="w-full lg:w-auto lg:sticky lg:top-4 lg:max-h-[calc(100vh-110px)] rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden flex shrink-0">
          <TerminologyPanel
            onSelectExample={(q) => handleAsk(q)}
            onClose={() => setSchemaGuideOpen(false)}
          />
        </div>
      )}
    </div>
  </div>

      {/* Teach AI Dialog */}
      <AskTrainingDialog
        isOpen={trainingOpen}
        onClose={() => setTrainingOpen(false)}
        onConfigSaved={(cfg) => setTrainingConfig(cfg)}
        initialTab={trainingInitialTab}
        prefillQuestion={trainingPrefillQuestion}
        failedSpec={trainingFailedSpec}
        onSaveAndRerun={(qText) => handleAsk(qText)}
      />
    </div>
  );
}
