"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { humanizeColumnName } from "@/lib/utils";
import {
  Send,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  Loader2,
  Bot,
  User,
  ChevronDown,
  ChevronUp,
  Sparkles,
  AlertCircle,
  MessageSquare,
  ChevronDownCircle,
  Clock,
  Terminal,
} from "lucide-react";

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

function CodeBlock({ className, children, ...props }: any) {
  const match = /language-(\w+)/.exec(className || "");
  const language = match ? match[1] : "";
  const code = String(children).replace(/\n$/, "");
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="group relative my-2 rounded-xl overflow-hidden border border-border/20 bg-[#0d1117] dark:bg-[#0d1117]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#161b22] border-b border-white/5">
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3 w-3 text-muted-foreground/50" />
          <span className="text-[10px] text-muted-foreground/50 font-mono">
            {language || "code"}
          </span>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground/40 hover:text-muted-foreground/80 hover:bg-white/5 transition-all"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3 text-[12px] leading-relaxed">
        <code className="text-gray-200 font-mono text-[12px] leading-relaxed">{code}</code>
      </div>
    </div>
  );
}

function InlineCode({ children, ...props }: any) {
  return (
    <code className="inline rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] font-mono text-foreground border border-border/30" {...props}>
      {children}
    </code>
  );
}

function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none text-[12px] leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const isInline = !match && !className;
            if (isInline) {
              return <InlineCode {...props}>{children}</InlineCode>;
            }
            return <CodeBlock className={className} {...props}>{children}</CodeBlock>;
          },
          p({ children }) {
            return <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>;
          },
          ul({ children }) {
            return <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>;
          },
          li({ children }) {
            return <li className="text-[12px] leading-relaxed">{children}</li>;
          },
          h1({ children }) {
            return <h1 className="text-base font-bold mt-3 mb-1.5">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="text-[14px] font-bold mt-3 mb-1.5">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="text-[13px] font-semibold mt-2 mb-1">{children}</h3>;
          },
          strong({ children }) {
            return <strong className="font-semibold text-foreground">{children}</strong>;
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto my-2 rounded-lg border border-border/20">
                <table className="min-w-full text-[11px] divide-y divide-border/20">{children}</table>
              </div>
            );
          },
          thead({ children }) {
            return <thead className="bg-muted/30">{children}</thead>;
          },
          th({ children }) {
            return <th className="px-3 py-2 text-left font-semibold text-muted-foreground">{children}</th>;
          },
          td({ children }) {
            return <td className="px-3 py-1.5 border-t border-border/10">{children}</td>;
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-2 border-primary/30 pl-3 my-2 text-muted-foreground italic">
                {children}
              </blockquote>
            );
          },
          hr() {
            return <hr className="my-3 border-border/20" />;
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2 hover:text-primary/80">
                {children}
              </a>
            );
          },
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
      title="Copy message"
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </button>
  );
}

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

function ScrollToBottom({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-3 flex items-center gap-1 rounded-full border border-border/40 bg-background/90 backdrop-blur-sm px-3 py-1.5 text-[10px] text-muted-foreground shadow-sm hover:shadow-md hover:text-foreground transition-all"
    >
      <ChevronDownCircle className="h-3 w-3" />
      Scroll to latest
    </button>
  );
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
  const [summaryOpen, setSummaryOpen] = useState(false);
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
    <div className="flex flex-col h-full min-h-0 relative">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border/30 bg-gradient-to-r from-card to-muted/10">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/10">
            <MessageSquare className="h-3.5 w-3.5 text-primary" />
          </div>
          <div>
            <span className="text-[12px] font-semibold text-foreground">Dataset Chat</span>
            <p className="text-[9px] text-muted-foreground/50 leading-none mt-0.5">
              Ask questions about your data
            </p>
          </div>
          <Badge
            variant="outline"
            className="text-[7px] px-1 py-0 h-3 text-muted-foreground uppercase tracking-wider border-border/30 ml-1"
          >
            LLM
          </Badge>
        </div>
        <div className="flex items-center gap-0.5">
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[10px] text-muted-foreground/60 hover:text-foreground"
              onClick={clearChat}
            >
              <Trash2 className="h-3 w-3 mr-1" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Scrollable content */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto min-h-0 scroll-smooth"
      >
        {/* Collapsible summary */}
        {summary?.summary && (
          <div className="mx-3 mt-3">
            <button
              onClick={() => setSummaryOpen(!summaryOpen)}
              className="flex items-center gap-2 w-full text-left px-3 py-2 rounded-lg bg-gradient-to-r from-primary/5 to-transparent border border-primary/10 hover:border-primary/20 transition-all"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="text-[11px] font-semibold text-foreground">
                Dataset Summary
              </span>
              {summary.is_fallback && (
                <Badge
                  variant="outline"
                  className="text-[7px] px-1 py-0 h-2.5 text-amber-500 border-amber-500/30 ml-0.5 uppercase tracking-wider"
                >
                  Fallback
                </Badge>
              )}
              <div className="flex-1" />
              {summaryOpen ? (
                <ChevronUp className="h-3 w-3 text-muted-foreground/40" />
              ) : (
                <ChevronDown className="h-3 w-3 text-muted-foreground/40" />
              )}
            </button>
            {summaryOpen && (
              <div className="mt-2 mx-1 px-3 py-3 rounded-xl bg-muted/10 border border-border/10 space-y-2.5">
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {summary.summary}
                </p>
                {summary.potential_issues && summary.potential_issues.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <AlertCircle className="h-2.5 w-2.5 text-amber-400" />
                      <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground/60">
                        Issues
                      </p>
                    </div>
                    <div className="space-y-1">
                      {summary.potential_issues.map((issue, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-1.5 text-[10px] text-muted-foreground bg-amber-500/5 rounded-md px-2 py-1"
                        >
                          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-amber-400" />
                          {String(issue)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Messages */}
        <div className="py-4 space-y-3">
          {messages.length === 0 && !loading && (
            <div className="text-center py-10 px-6 space-y-5">
              <div className="flex justify-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-primary/5 ring-1 ring-primary/10">
                  <MessageSquare className="h-6 w-6 text-primary/60" />
                </div>
              </div>
              <div>
                <p className="text-[13px] text-foreground font-medium">
                  Ask me anything about this dataset
                </p>
                <p className="text-[11px] text-muted-foreground/50 mt-1">
                  {rowCount?.toLocaleString() ?? "N/A"} rows &middot; {columns.length} columns
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5 max-w-lg mx-auto">
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => sendMessage(s)}
                    className="text-[10px] px-3 py-1.5 rounded-full border border-border/30 bg-gradient-to-r from-muted/20 to-muted/5 text-muted-foreground hover:from-primary/10 hover:to-primary/5 hover:border-primary/20 hover:text-foreground transition-all"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-center gap-1 text-[9px] text-muted-foreground/30">
                <Clock className="h-2.5 w-2.5" />
                Responses powered by your configured LLM
              </div>
            </div>
          )}

          {messages.map((msg, i) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={i}
                className={`flex gap-2.5 ${isUser ? "justify-end px-4" : "justify-start px-4"}`}
              >
                {!isUser && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/10 mt-0.5">
                    <Bot className="h-3.5 w-3.5 text-primary" />
                  </div>
                )}
                <div className={`group max-w-[78%] ${isUser ? "order-1" : "order-1"}`}>
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 ${
                      isUser
                        ? "bg-gradient-to-br from-primary to-primary/90 text-primary-foreground shadow-sm shadow-primary/20"
                        : "bg-muted/15 border border-border/15"
                    }`}
                  >
                    {isUser ? (
                      <p className="text-[12px] leading-relaxed whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                    ) : (
                      <MarkdownContent content={msg.content} />
                    )}
                  </div>
                  <div
                    className={`flex items-center gap-2 mt-0.5 ${
                      isUser ? "justify-end" : "justify-start"
                    } opacity-0 group-hover:opacity-100 transition-opacity`}
                  >
                    <span className="text-[9px] text-muted-foreground/30">
                      {formatConvTime(msg.timestamp)}
                    </span>
                    {!isUser && <CopyButton text={msg.content} />}
                    {!isUser && messages.length > 1 && (
                      <button
                        onClick={regenerate}
                        className="p-1 rounded hover:bg-white/10 text-muted-foreground/30 hover:text-muted-foreground/70 transition-all"
                        title="Regenerate"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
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
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-destructive/20 to-destructive/5 ring-1 ring-destructive/10">
                <AlertCircle className="h-3.5 w-3.5 text-destructive" />
              </div>
              <div className="rounded-2xl px-3.5 py-2.5 bg-destructive/5 border border-destructive/10">
                <p className="text-[11px] text-destructive/90">{error}</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 mt-1.5 text-[10px] text-destructive/70 hover:text-destructive"
                  onClick={() => sendMessage(messages[messages.length - 1]?.content || "")}
                >
                  <RefreshCw className="h-2.5 w-2.5 mr-1" />
                  Retry
                </Button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Scroll to bottom floating button */}
      {isScrolledUp && messages.length > 0 && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-10">
          <ScrollToBottom onClick={() => { setIsScrolledUp(false); scrollToBottom(true); }} />
        </div>
      )}

      {/* Input */}
      <div className="border-t border-border/20 bg-gradient-to-r from-card to-muted/10 p-3">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="flex-1 relative">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about this dataset..."
              disabled={loading}
              className="w-full h-9 rounded-xl border border-border/30 bg-background/80 px-4 text-[12px] placeholder:text-muted-foreground/30 focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30 disabled:opacity-50 transition-all"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            className="h-9 w-9 p-0 rounded-xl shrink-0"
            disabled={!input.trim() || loading}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
