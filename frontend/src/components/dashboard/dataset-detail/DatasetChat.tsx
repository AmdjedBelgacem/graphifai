"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Check, ChevronDown, Copy, Loader2, MessageSquare, RefreshCw, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { humanizeColumnName } from "@/lib/utils";
import { Notice } from "@/components/workbench";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

interface DatasetSummary {
  summary?: string;
  feature_suggestions?: string[];
  potential_issues?: string[];
  quality_score?: number;
  is_fallback?: boolean;
}

interface DatasetChatProps {
  slug: string;
  datasetId: string;
  datasetName: string;
  summary: DatasetSummary | null;
  columns: Array<{ name: string; dtype: string }>;
  rowCount: number | null;
  chatHistory: ChatMessage[];
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [text]);
  return (
    <button onClick={copy} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-subhead text-muted-foreground hover:bg-fill hover:text-foreground" title={label}>
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </button>
  );
}

function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="max-w-none text-callout leading-relaxed text-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const isBlock = /language-(\w+)/.test(className || "");
            const code = String(children).replace(/\n$/, "");
            if (!isBlock && !className) {
              return <code className="rounded-[5px] bg-fill px-1.5 py-0.5 font-mono text-[0.92em]" {...props}>{children}</code>;
            }
            return (
              <span className="my-2 block overflow-hidden rounded-[10px] bg-background ring-1 ring-separator">
                <span className="flex items-center justify-between px-3 py-1 hairline-b">
                  <span className="font-mono text-[11px] text-muted-foreground">{/language-(\w+)/.exec(className || "")?.[1] ?? "code"}</span>
                  <CopyButton text={code} />
                </span>
                <code className="block overflow-x-auto whitespace-pre p-3 font-mono text-subhead">{code}</code>
              </span>
            );
          },
          p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
          h1: ({ children }) => <h3 className="mt-3 mb-1.5 text-section">{children}</h3>,
          h2: ({ children }) => <h3 className="mt-3 mb-1.5 text-section">{children}</h3>,
          h3: ({ children }) => <h4 className="mt-2 mb-1 text-callout font-semibold">{children}</h4>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          table: ({ children }) => (
            <span className="my-2 block overflow-x-auto rounded-[10px] ring-1 ring-separator">
              <table className="min-w-full text-subhead">{children}</table>
            </span>
          ),
          th: ({ children }) => <th className="bg-background px-3 py-1.5 text-left font-medium text-muted-foreground">{children}</th>,
          td: ({ children }) => <td className="px-3 py-1.5 shadow-[inset_0_0.5px_0_var(--separator)]">{children}</td>,
          blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-separator pl-3 text-muted-foreground">{children}</blockquote>,
          hr: () => <hr className="my-3 border-separator" />,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">{children}</a>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function getSuggestions(
  name: string,
  columns: Array<{ name: string; dtype: string }>,
): string[] {
  const numericCols = columns.filter((c) =>
    c.dtype?.startsWith("int") || c.dtype?.startsWith("float"),
  );
  const catCols = columns.filter((c) => c.dtype === "object");
  const suggestions: string[] = [];

  if (numericCols.length > 0) {
    suggestions.push(`What's the distribution of ${humanizeColumnName(numericCols[0].name)}?`);
  }
  if (catCols.length > 0) {
    suggestions.push(`Show me the value counts for ${humanizeColumnName(catCols[0].name)}`);
  }
  suggestions.push("Are there any outliers or data quality issues?");
  suggestions.push("What model would you recommend for this dataset?");
  if (numericCols.length >= 2) {
    suggestions.push(
      `What's the correlation between ${humanizeColumnName(numericCols[0].name)} and ${humanizeColumnName(numericCols[1].name)}?`,
    );
  }
  suggestions.push("Suggest the best visualizations for this data");
  return suggestions.slice(0, 4);
}

function formatConvTime(ts: string): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function DatasetChat({
  slug,
  datasetId,
  datasetName,
  summary,
  columns,
  rowCount,
  chatHistory,
}: DatasetChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(chatHistory);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMessages(chatHistory);
  }, [chatHistory]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    if (!isScrolledUp) {
      scrollToBottom(!loading);
    }
  }, [messages, loading, isScrolledUp, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const threshold = 100;
    setIsScrolledUp(el.scrollHeight - el.scrollTop - el.clientHeight > threshold);
  }, []);

  const suggestions = getSuggestions(datasetName, columns);

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading) return;
    const userMsg: ChatMessage = {
      role: "user",
      content: text.trim(),
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    setError(null);

    try {
      const result = await apiClient.post<{
        reply: string;
        history: ChatMessage[];
      }>(`/workspaces/${slug}/datasets/${datasetId}/chat`, {
        body: { message: text.trim() },
      });
      setMessages(result.history);
    } catch {
      setError("Failed to get a response. Please check your connection and try again.");
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const clearChat = async () => {
    try {
      await apiClient.delete(`/workspaces/${slug}/datasets/${datasetId}/chat`);
      setMessages([]);
      setError(null);
    } catch {
      // ignore
    }
  };

  const regenerate = async () => {
    if (messages.length < 2 || loading) return;
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUserMsg) return;
    setMessages((prev) => prev.slice(0, -1));
    await sendMessage(lastUserMsg.content);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <div className="relative flex h-[min(68dvh,720px)] min-h-[420px] flex-col overflow-hidden rounded-[12px] bg-card ring-1 ring-separator">
      <div className="flex items-center justify-between gap-2 px-4 py-2 hairline-b">
        <p className="text-subhead text-muted-foreground">
          Answers come from the full data through read-only queries{summary?.is_fallback ? " · no AI provider set, answers are limited" : ""}.
        </p>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearChat}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </Button>
        )}
      </div>

      <div ref={scrollContainerRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
          {messages.length === 0 && !loading && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <MessageSquare className="h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <p className="text-section">Ask about {datasetName}</p>
                <p className="mt-0.5 text-subhead text-muted-foreground">
                  {rowCount?.toLocaleString() ?? "—"} rows · {columns.length} columns
                </p>
              </div>
              <div className="mt-1 flex max-w-xl flex-wrap justify-center gap-2">
                {suggestions.map((q) => (
                  <button key={q} onClick={() => sendMessage(q)}
                    className="rounded-full bg-fill px-3 py-1.5 text-subhead text-foreground transition-colors hover:bg-fill-strong">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) => {
            const isUser = msg.role === "user";
            return isUser ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap break-words rounded-[18px] rounded-br-[6px] bg-primary px-3.5 py-2 text-callout text-primary-foreground">
                  {msg.content}
                </p>
              </div>
            ) : (
              <div key={i} className="group space-y-1">
                <MarkdownContent content={msg.content} />
                <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <span className="mr-1 text-[11px] text-muted-foreground">{formatConvTime(msg.timestamp)}</span>
                  <CopyButton text={msg.content} />
                  {i === messages.length - 1 && messages.length > 1 && (
                    <button onClick={regenerate} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-subhead text-muted-foreground hover:bg-fill hover:text-foreground">
                      <RefreshCw className="h-3.5 w-3.5" />
                      Try again
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-2 text-subhead text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Looking at the data…
            </div>
          )}

          {error && (
            <Notice tone="destructive" action={
              <Button variant="ghost" size="sm" onClick={() => sendMessage(messages[messages.length - 1]?.content || "")}>
                <RefreshCw className="h-3.5 w-3.5" />Retry
              </Button>
            }>{error}</Notice>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {isScrolledUp && messages.length > 0 && (
        <button
          onClick={() => { setIsScrolledUp(false); scrollToBottom(true); }}
          className="material absolute bottom-[68px] left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full px-3 py-1.5 text-subhead text-foreground shadow-md ring-1 ring-separator"
        >
          <ChevronDown className="h-3.5 w-3.5" />
          Latest
        </button>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2 px-3 py-2.5 hairline-t">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about the data"
          disabled={loading}
          aria-label="Your question"
          data-tour="chat-input"
          className="h-9 flex-1 rounded-full bg-fill px-4 text-callout text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          aria-label="Send"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-30"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.5} />}
        </button>
      </form>
    </div>
  );
}
