"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { Sparkles, X, Send, Info, GraduationCap, HelpCircle, RotateCcw, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResultsView } from "@/components/ask/results-view";
import { AskTrainingDialog } from "@/components/ask/ask-training-dialog";
import { AskQueryCoach, LiveQueryHintBar } from "@/components/ask/ask-query-coach";
import { canAccessAskProspectPlus } from "@/lib/lead-permissions";
import { AiThinkingWave } from "@/components/ai-thinking-wave";
import { CopyButton } from "@/components/ui/copy-button";
import type { AskPageContext } from "@/lib/ask/query-spec";

function buildPageContext(pathname: string | null): AskPageContext | null {
  if (!pathname) return null;
  const clean = pathname.split("?")[0];
  const segments = clean.split("/").filter(Boolean);

  if (segments[0] === "admin" && segments[1] === "debt-management" && segments[2] && !["overview", "allocations"].includes(segments[2])) {
    const companyId = decodeURIComponent(segments[2]);
    return { pathname: clean, section: "debt_management", entityType: "companies", entityId: companyId, companyId };
  }
  if (segments[0] === "customer-success" && segments[1] === "requests" && segments[2]) {
    const requestId = decodeURIComponent(segments[2]);
    return { pathname: clean, section: "cs_request", entityType: "cs_requests", entityId: requestId, requestId };
  }
  if (segments[0] === "leads" && segments[1]) {
    const leadId = decodeURIComponent(segments[1]);
    return { pathname: clean, section: "lead", entityType: "leads", entityId: leadId, leadId };
  }
  if (segments[0] === "companies" && segments[1]) {
    const companyId = decodeURIComponent(segments[1]);
    return { pathname: clean, section: "company", entityType: "companies", entityId: companyId, companyId };
  }
  if (segments[0] === "lpo-leads" && segments[1]) {
    const id = decodeURIComponent(segments[1]);
    return { pathname: clean, section: "lpo_lead", entityType: "lpo_leads", entityId: id };
  }
  if (segments[0] === "tickets" && segments[1]) {
    const id = decodeURIComponent(segments[1]);
    return { pathname: clean, section: "ticket", entityType: "tickets", entityId: id };
  }
  return { pathname: clean, section: "general" };
}

interface Message {
  id: string;
  sender: "user" | "bot";
  text?: string;
  result?: any;
  error?: string;
  searchDiagnostic?: any;
}

export function AskChatbot() {
  const pathname = usePathname();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [trainingPrefillQuestion, setTrainingPrefillQuestion] = useState("");
  const [trainingFailedSpec, setTrainingFailedSpec] = useState<any>(null);
  const [showGuide, setShowGuide] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "bot",
      text: "Hi! Ask me about leads, multi-site child invoices, service rates, fuel surcharges, LPO+, CS requests, or franchisee territories."
    }
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const pageContext = useMemo(() => buildPageContext(pathname), [pathname]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  const isAllowed = !!user && canAccessAskProspectPlus(userProfile, isSuperAdmin);
  if (!isAllowed || pathname?.startsWith("/ask")) return null;

  const openTrainer = (qText: string = "", failedSpec: any = null) => {
    setTrainingPrefillQuestion(qText);
    setTrainingFailedSpec(failedSpec);
    setTrainingOpen(true);
  };

  const handleSend = async (overrideQuestion?: string) => {
    const trimmed = (overrideQuestion ?? question).trim();
    if (!trimmed || loading) return;

    const userMsgId = Math.random().toString();
    const newUserMsg: Message = {
      id: userMsgId,
      sender: "user",
      text: trimmed
    };

    const lastBotMsg = [...messages].reverse().find((m) => m.sender === "bot" && m.result?.spec);
    const previousSpec = lastBotMsg?.result?.spec || null;
    const conversationHistory = messages.map((m) => ({
      sender: m.sender,
      text: m.text,
      humanSummary: m.result?.humanSummary
    }));

    setMessages((prev) => [...prev, newUserMsg]);
    if (!overrideQuestion) setQuestion("");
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
          previousSpec,
          pageContext: pageContext
            ? {
                ...pageContext,
                recordTitle: typeof document !== "undefined" ? document.title : undefined,
              }
            : undefined,
        })
      });

      const data = await res.json();

      const botMsgId = Math.random().toString();
      if (!res.ok || data.error) {
        setMessages((prev) => [
          ...prev,
          {
            id: botMsgId,
            sender: "bot",
            error: data.error || "Failed to query database.",
            searchDiagnostic: data.searchDiagnostic
          }
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: botMsgId,
            sender: "bot",
            text: data.humanSummary,
            result: data
          }
        ]);
      }
    } catch (err: any) {
      console.error("Chatbot query error:", err);
      setMessages((prev) => [
        ...prev,
        {
          id: Math.random().toString(),
          sender: "bot",
          error: err.message || "An unexpected error occurred."
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Floating Action Button - Hidden on mobile viewports */}
      <div className="hidden md:block fixed bottom-6 right-6 z-50">
        <div className="relative group">
          {!isOpen && (
            <span className="absolute -inset-1 rounded-full bg-gradient-to-r from-sky-400 via-[#095c7b] to-teal-400 opacity-75 blur-xs group-hover:opacity-100 transition duration-500 animate-pulse" />
          )}
          <Button
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Close Ask Prospect+ Assistant" : "Open Ask Prospect+ Assistant"}
            className={`relative h-14 w-14 rounded-full shadow-xl flex items-center justify-center transition-[transform,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-95 border-none cursor-pointer ${
              isOpen
                ? "bg-rose-600 hover:bg-rose-700 text-white"
                : "bg-[#095c7b] hover:bg-[#07475f] text-white"
            }`}
          >
            {isOpen ? (
              <X className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Sparkles className="h-6 w-6" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Slide-out Drawer Container */}
      <div
        className={`hidden md:flex fixed top-0 right-0 h-full w-[480px] max-w-[90vw] bg-white/95 backdrop-blur-md border-l border-slate-200 shadow-2xl z-40 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] flex-col ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-200 bg-gradient-to-r from-[#095c7b] to-[#103d39] text-white flex items-center justify-between shrink-0 shadow-xs">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-white/10 backdrop-blur-xs">
              <Sparkles className="h-5 w-5 text-[#eaf143]" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-serif font-semibold text-base leading-tight">Ask Prospect+ Assistant</h3>
              <p className="text-[10px] text-sky-200">
                {pageContext?.entityId
                  ? `Page-Aware • ${pageContext.section?.replace("_", " ").toUpperCase()}`
                  : "CRM Analytics, AI Tools & Actions"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setMessages((prev) => prev.slice(0, 1));
                  setShowGuide(false);
                }}
                title="Start a new conversation"
                aria-label="Start a new conversation"
                className="text-white/90 hover:text-white transition p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowGuide((prev) => !prev)}
              title="How to ask Prospect+"
              className={`transition px-2 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer ${
                showGuide
                  ? "bg-white/20 text-white"
                  : "text-white/90 hover:text-white hover:bg-white/10"
              }`}
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>Guide</span>
            </button>
            <button
              type="button"
              onClick={() => openTrainer("")}
              title="Teach & Personalize AI"
              className="text-white/90 hover:text-white transition px-2 py-1 rounded-lg hover:bg-white/10 text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              <span>Teach AI</span>
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close drawer"
              className="text-white/80 hover:text-white transition p-1 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Active Page Context Bar */}
        {pageContext?.entityId && (
          <div className="px-4 py-2 bg-sky-50 border-b border-sky-200/80 flex flex-col gap-1.5 shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#095c7b]">
              <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Context active:{" "}
                <strong className="capitalize">
                  {pageContext.section?.replace("_", " ")}
                </strong>{" "}
                ({pageContext.entityId})
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {pageContext.section === "debt_management" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion("Add debt note: ");
                      setTimeout(() => inputRef.current?.focus(), 0);
                    }}
                    className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    + Add Debt Note
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSend("Draft a payment reminder email for this account")}
                    className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    Draft Reminder Email
                  </button>
                </>
              )}
              {pageContext.section === "cs_request" && (
                <button
                  type="button"
                  onClick={() => {
                    setQuestion("Add CS note: ");
                    setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                  className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                >
                  + Add CS Request Note
                </button>
              )}
              {(pageContext.section === "lead" || pageContext.section === "company") && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSend("What is the next best action for this account?")}
                    className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    Next Best Action
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSend("Draft a follow-up email for this account")}
                    className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    Draft Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion("Add note to this account: ");
                      setTimeout(() => inputRef.current?.focus(), 0);
                    }}
                    className="text-[10px] bg-white hover:bg-sky-100 text-[#095c7b] border border-sky-200 px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    + Add Note
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Content Panel */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 bg-[#d0dfcd]/45">
          {messages.map((msg, msgIdx) => {
            const precedingUserQuestion =
              msg.sender === "bot" && msgIdx > 0 && messages[msgIdx - 1]?.sender === "user"
                ? messages[msgIdx - 1].text
                : undefined;

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${
                  msg.sender === "user" ? "items-end" : "items-start"
                }`}
              >
                {msg.text && (
                  <div
                    className={`group/msg relative max-w-[85%] p-3 rounded-2xl text-sm leading-relaxed transition-all ${
                      msg.sender === "user"
                        ? "bg-[#095c7b] text-white rounded-br-none shadow-2xs"
                        : "bg-white border border-slate-200 text-slate-800 rounded-bl-none shadow-2xs"
                    }`}
                  >
                    <div>{msg.text}</div>
                    {msg.sender === "bot" && (
                      <div className="mt-1 flex justify-end">
                        <CopyButton textToCopy={msg.text} size="xs" />
                      </div>
                    )}
                  </div>
                )}

                {msg.error && (
                  <div className="max-w-[90%] p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl rounded-bl-none text-xs leading-relaxed flex flex-col gap-2 shadow-2xs">
                    <div className="flex items-start gap-2">
                      <Info className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" aria-hidden="true" />
                      <div>{msg.error}</div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openTrainer(precedingUserQuestion || "", msg.searchDiagnostic)}
                      className="self-start bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-7 px-2.5 gap-1 font-semibold cursor-pointer"
                    >
                      <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                      Teach AI What This Means
                    </Button>
                  </div>
                )}

                {msg.result && (
                  <div className="w-full mt-1 max-w-full overflow-hidden bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs">
                    <ResultsView
                      collection={msg.result.spec.collection}
                      intent={msg.result.spec.intent}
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
                      onFollowUpClick={(q) => handleSend(q)}
                      onTeachAiClick={(qText, failedSpec) => openTrainer(qText, failedSpec)}
                      userName={user.displayName || user.email || "Prospect+ User"}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="self-start w-full max-w-[90%]">
              <AiThinkingWave text="Analyzing CRM database..." />
            </div>
          )}

          {(messages.length === 1 || showGuide) && !loading && (
            <AskQueryCoach
              compact
              onSelectTemplate={(template, autoRun) => {
                setShowGuide(false);
                if (autoRun) {
                  handleSend(template);
                } else {
                  setQuestion(template);
                  setTimeout(() => inputRef.current?.focus(), 0);
                }
              }}
            />
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-3 border-t border-slate-200 bg-white shrink-0">
          <LiveQueryHintBar
            draft={question}
            onApplyHint={(addition) => {
              setQuestion((prev) => `${prev.trimEnd()}${addition}`);
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
          />
          <div className="flex items-center gap-2">
            <Input
              ref={inputRef}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask your query (e.g. 'Show my hot leads')"
              className="flex-1 bg-slate-50 border-slate-200 focus-visible:ring-[#095c7b] text-sm h-10"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSend();
              }}
              disabled={loading}
            />
            <Button
              type="button"
              onClick={() => handleSend()}
              disabled={loading || !question.trim()}
              aria-label="Send query"
              className="bg-[#095c7b] hover:bg-[#07475f] text-white shrink-0 h-10 w-10 p-0 rounded-lg flex items-center justify-center cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="text-[11px] text-center text-slate-500 mt-1.5">
            60 CRM collections &amp; role-based security active &bull; Press Enter to send
          </div>
        </div>
      </div>

      {/* Teach AI Dialog */}
      <AskTrainingDialog
        isOpen={trainingOpen}
        onClose={() => setTrainingOpen(false)}
        initialTab="corrections"
        prefillQuestion={trainingPrefillQuestion}
        failedSpec={trainingFailedSpec}
        onSaveAndRerun={(qText) => handleSend(qText)}
      />
    </>
  );
}
