"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Sparkles, Send, Loader2, X, Trash2, RefreshCw, Copy, Check, MessageSquare } from "lucide-react";
import { useGraphai } from "@/contexts/GraphaiContext";
import { apiClient } from "@/lib/api-client";
import { GraphaiContextCard } from "./GraphaiContextCard";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { getGraphaiSuggestions } from "./graphai-suggestions";

function TypingIndicator() {
  return (
    <div className="flex items-center gap-1 py-1" aria-label="Thinking">
      {[0, 150, 300].map((d) => (
        <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50" style={{ animationDelay: `${d}ms` }} />
      ))}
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
      className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
      title="Copy"
      aria-label="Copy"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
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
      className="material fixed bottom-4 right-4 z-[55] flex h-[min(580px,calc(100dvh-2rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[18px] shadow-2xl ring-1 ring-separator animate-fade-in-up"
      style={{ animationDuration: "200ms" }}
      role="dialog"
      aria-label="Assistant"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3 hairline-b">
        <div className="flex min-w-0 items-center gap-2.5">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-section text-foreground">Assistant</p>
            <p className="truncate text-subhead text-muted-foreground">
              {activeContext ? `About this ${activeContext.type.replace("_", " ")}` : "Click a chart or table to ask about it"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {messages.length > 0 && (
            <button
              onClick={clearChat}
              className="flex h-7 items-center gap-1 rounded-full px-2.5 text-subhead text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          )}
          <button
            onClick={() => setIsOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
            aria-label="Close assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Context card */}
      {activeContext && <GraphaiContextCard context={activeContext} />}

      {/* Messages */}
      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto bg-card">
        <div className="space-y-4 px-4 py-4">
          {!activeContext && messages.length === 0 && (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
              <MessageSquare className="mb-1 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} aria-hidden="true" />
              <p className="text-section text-foreground">Click any chart or table</p>
              <p className="max-w-xs text-callout text-muted-foreground">
                Point at a data point or a table row and click it to ask about it here.
              </p>
            </div>
          )}

          {activeContext && messages.length === 0 && !loading && (
            <div className="space-y-3 py-6 text-center">
              <p className="text-callout text-muted-foreground">Ask about this {activeContext.type.replace("_", " ")}</p>
              {suggestions.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {suggestions.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => sendMessage(s.message)}
                      className="rounded-full bg-fill px-3 py-1.5 text-subhead text-foreground transition-colors hover:bg-fill-strong"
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
              <div key={i} className={`group flex ${isUser ? "justify-end" : "justify-start"}`}>
                <div className={isUser ? "max-w-[85%]" : "w-full"}>
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words rounded-[18px] bg-primary px-3.5 py-2 text-callout text-primary-foreground">
                      {msg.content}
                    </p>
                  ) : (
                    <div className="text-callout text-foreground">
                      <MarkdownRenderer content={msg.content} />
                    </div>
                  )}
                  <div className={`mt-1 flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100 ${isUser ? "justify-end" : "justify-start"}`}>
                    <span className="text-[11px] text-muted-foreground">{formatTime(msg.timestamp)}</span>
                    {!isUser && <CopyButton text={msg.content} />}
                  </div>
                </div>
              </div>
            );
          })}

          {loading && <TypingIndicator />}

          {error && (
            <div className="flex items-start gap-2.5 rounded-[10px] bg-destructive-wash px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-callout text-destructive">{error}</p>
                <button
                  onClick={() => sendMessage(messages[messages.length - 1]?.content || "")}
                  className="mt-1 flex items-center gap-1 text-subhead text-link hover:underline"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input */}
      <div className="shrink-0 bg-card p-3 hairline-t">
        <form onSubmit={handleSubmit} className="flex items-center gap-2 rounded-full bg-fill py-1 pl-4 pr-1">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={activeContext ? `Ask about this ${activeContext.type.replace("_", " ")}…` : "Select a chart or table first"}
            disabled={loading || !activeContext}
            aria-label="Message"
            className="h-8 min-w-0 flex-1 bg-transparent text-callout text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
          />
          <button
            type="submit"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
            disabled={!input.trim() || loading || !activeContext}
            aria-label="Send"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
