"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Sparkles, Send, Loader2, Bot, User, X, Trash2, RefreshCw, Copy, Check, MessageSquare } from "lucide-react";
import { useGraphai } from "@/contexts/GraphaiContext";
import { apiClient } from "@/lib/api-client";
import { GraphaiContextCard } from "./GraphaiContextCard";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { getGraphaiSuggestions } from "./graphai-suggestions";

function TypingIndicator() {
  return (
    <div className="flex gap-2 justify-start px-4">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/10">
        <Bot className="h-3.5 w-3.5 text-primary" />
      </div>
      <div className="rounded-2xl px-4 py-3 bg-muted/20 border border-border/20">
        <div className="flex items-center gap-1.5">
          <span className="flex gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: "0ms" }} />
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: "150ms" }} />
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40 animate-bounce" style={{ animationDelay: "300ms" }} />
          </span>
        </div>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [text]);
  return (
    <button
      onClick={handleCopy}
      className="p-1 rounded hover:bg-white/10 text-muted-foreground/30 hover:text-muted-foreground/70 transition-all"
      title="Copy"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function GraphaiPanel() {
  const {
    isOpen,
    setIsOpen,
    activeContext,
    messages,
    addMessage,
    setMessages,
    clearChat,
    loading,
    setLoading,
    error,
    setError,
  } = useGraphai();

  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    if (isOpen) scrollToBottom(!loading);
  }, [messages, loading, isOpen, scrollToBottom]);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen, activeContext]);

  const suggestions = getGraphaiSuggestions(activeContext);

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading || !activeContext) return;
    const userMsg = { role: "user" as const, content: text.trim(), timestamp: new Date().toISOString() };
    addMessage(userMsg);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const result = await apiClient.post<{ reply: string; history: any[] }>(
        `/workspaces/${activeContext.slug}/graphai`,
        {
          body: {
            message: text.trim(),
            context: {
              type: activeContext.type,
              label: activeContext.label,
              data: activeContext.data,
              page: activeContext.page,
            },
            history: messages.map((m) => ({ role: m.role, content: m.content })),
          },
        },
      );
      setMessages(result.history);
    } catch {
      setError("Failed to get a response. Please try again.");
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed bottom-20 right-6 z-40 w-[420px] h-[580px] rounded-2xl border border-border/30 bg-card shadow-2xl flex flex-col overflow-hidden animate-fade-in-up"
      style={{ animationDuration: "200ms" }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/20 bg-gradient-to-r from-card to-muted/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/10">
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <div>
            <span className="text-[13px] font-semibold text-foreground">Graphai</span>
            <p className="text-[9px] text-muted-foreground/50 leading-none mt-0.5">
              {activeContext ? "Context-aware assistant" : "Click an element to start"}
            </p>
          </div>
          {activeContext && (
            <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium capitalize border border-primary/10">
              {activeContext.type.replace("_", " ")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {messages.length > 0 && (
            <button
              onClick={clearChat}
              className="flex h-7 items-center gap-1 px-2 text-[10px] text-muted-foreground/50 hover:text-foreground rounded-lg hover:bg-muted/30 transition-colors"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
          <button
            onClick={() => setIsOpen(false)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground/40 hover:text-foreground hover:bg-muted/30 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Context card */}
      {activeContext && <GraphaiContextCard context={activeContext} />}

      {/* Messages */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto min-h-0">
        <div className="py-3 space-y-3">
          {!activeContext && messages.length === 0 && (
            <div className="text-center py-12 px-6 space-y-4">
              <div className="flex justify-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 ring-1 ring-primary/10">
                  <MessageSquare className="h-6 w-6 text-primary/60" />
                </div>
              </div>
              <div>
                <p className="text-[13px] text-foreground font-medium">Click any chart or table</p>
                <p className="text-[11px] text-muted-foreground/50 mt-1">
                  Hover over data points or table rows and click to analyze them with Graphai
                </p>
              </div>
            </div>
          )}

          {activeContext && messages.length === 0 && !loading && (
            <div className="text-center py-8 px-6 space-y-4">
              <p className="text-[11px] text-muted-foreground/50">
                Ask about this {activeContext.type.replace("_", " ")}
              </p>
              {suggestions.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {suggestions.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => sendMessage(s.message)}
                      className="text-[10px] px-3 py-1.5 rounded-full border border-border/30 bg-gradient-to-r from-muted/20 to-muted/5 text-muted-foreground hover:from-primary/10 hover:to-primary/5 hover:border-primary/20 hover:text-foreground transition-all"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.map((msg, i) => {
            const isUser = msg.role === "user";
            return (
              <div key={i} className={`flex gap-2.5 ${isUser ? "justify-end px-4" : "justify-start px-4"}`}>
                {!isUser && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/10 mt-0.5">
                    <Bot className="h-3.5 w-3.5 text-primary" />
                  </div>
                )}
                <div className="group max-w-[80%]">
                  <div className={`rounded-2xl px-3.5 py-2.5 ${
                    isUser
                      ? "bg-gradient-to-br from-primary to-primary/90 text-primary-foreground shadow-sm shadow-primary/20"
                      : "bg-muted/15 border border-border/15"
                  }`}>
                    {isUser ? (
                      <p className="text-[12px] leading-relaxed whitespace-pre-wrap break-words">{msg.content}</p>
                    ) : (
                      <MarkdownRenderer content={msg.content} />
                    )}
                  </div>
                  <div className={`flex items-center gap-2 mt-0.5 ${isUser ? "justify-end" : "justify-start"} opacity-0 group-hover:opacity-100 transition-opacity`}>
                    <span className="text-[9px] text-muted-foreground/30">{formatTime(msg.timestamp)}</span>
                    {!isUser && <CopyButton text={msg.content} />}
                  </div>
                </div>
                {isUser && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-muted-foreground/20 to-muted-foreground/5 ring-1 ring-muted-foreground/10 mt-0.5">
                    <User className="h-3.5 w-3.5 text-muted-foreground/70" />
                  </div>
                )}
              </div>
            );
          })}

          {loading && <TypingIndicator />}

          {error && (
            <div className="flex gap-2.5 justify-start px-4">
              <div className="rounded-2xl px-3.5 py-2.5 bg-destructive/5 border border-destructive/10">
                <p className="text-[11px] text-destructive/90">{error}</p>
                <button
                  onClick={() => sendMessage(messages[messages.length - 1]?.content || "")}
                  className="flex items-center gap-1 mt-1.5 text-[10px] text-destructive/70 hover:text-destructive"
                >
                  <RefreshCw className="h-2.5 w-2.5" />Retry
                </button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input */}
      <div className="border-t border-border/20 bg-gradient-to-r from-card to-muted/10 p-3 shrink-0">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="flex-1 relative">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={activeContext ? `Ask about this ${activeContext.type.replace("_", " ")}...` : "Select an element first..."}
              disabled={loading || !activeContext}
              className="w-full h-9 rounded-xl border border-border/30 bg-background/80 px-4 text-[12px] placeholder:text-muted-foreground/30 focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30 disabled:opacity-50 transition-all"
            />
          </div>
          <button
            type="submit"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shrink-0 disabled:opacity-50 transition-colors"
            disabled={!input.trim() || loading || !activeContext}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </button>
        </form>
      </div>
    </div>
  );
}
