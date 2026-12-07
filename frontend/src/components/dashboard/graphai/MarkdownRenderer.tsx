"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useState, useCallback } from "react";
import { Copy, Check, Terminal } from "lucide-react";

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
    <div className="group relative my-2 rounded-xl overflow-hidden border border-border/20 bg-[#0d1117]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#161b22] border-b border-white/5">
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3 w-3 text-muted-foreground/50" />
          <span className="text-[10px] text-muted-foreground/50 font-mono">{language || "code"}</span>
        </div>
        <button onClick={handleCopy} className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground/40 hover:text-muted-foreground/80 hover:bg-white/5 transition-all">
          {copied ? (
            <><Check className="h-3 w-3 text-emerald-400" /><span className="text-emerald-400">Copied</span></>
          ) : (
            <><Copy className="h-3 w-3" />Copy</>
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

export function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none text-[12px] leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const isInline = !match && !className;
            if (isInline) return <InlineCode {...props}>{children}</InlineCode>;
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
