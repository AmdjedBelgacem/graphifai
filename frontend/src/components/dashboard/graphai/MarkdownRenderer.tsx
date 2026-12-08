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
    <div className="group relative my-2 overflow-hidden rounded-[10px] bg-background ring-1 ring-separator">
      <div className="flex items-center justify-between px-3 py-1.5 hairline-b">
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-[11px] text-muted-foreground font-mono">{language || "code"}</span>
        </div>
        <button onClick={handleCopy} className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] text-muted-foreground hover:text-foreground hover:bg-fill transition-colors">
          {copied ? (
            <><Check className="h-3 w-3 text-success" /><span className="text-success">Copied</span></>
          ) : (
            <><Copy className="h-3 w-3" />Copy</>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3 text-subhead leading-relaxed">
        <code className="text-foreground font-mono text-subhead leading-relaxed">{code}</code>
      </div>
    </div>
  );
}

function InlineCode({ children, ...props }: any) {
  return (
    <code className="inline rounded-[5px] bg-fill px-1 py-px font-mono text-[0.92em] text-foreground" {...props}>
      {children}
    </code>
  );
}

export function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="max-w-none text-callout leading-relaxed">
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
            return <li className="leading-relaxed">{children}</li>;
          },
          h1({ children }) {
            return <h1 className="text-section mt-3 mb-1.5">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="text-section mt-3 mb-1.5">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="text-callout font-semibold mt-2 mb-1">{children}</h3>;
          },
          strong({ children }) {
            return <strong className="font-semibold text-foreground">{children}</strong>;
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto my-2 rounded-[10px] ring-1 ring-separator">
                <table className="min-w-full text-subhead divide-y divide-separator">{children}</table>
              </div>
            );
          },
          thead({ children }) {
            return <thead className="bg-background">{children}</thead>;
          },
          th({ children }) {
            return <th className="px-3 py-2 text-left font-semibold text-muted-foreground">{children}</th>;
          },
          td({ children }) {
            return <td className="px-3 py-1.5 shadow-[inset_0_0.5px_0_var(--separator)]">{children}</td>;
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-2 border-primary/30 pl-3 my-2 text-muted-foreground italic">
                {children}
              </blockquote>
            );
          },
          hr() {
            return <hr className="my-3 border-separator" />;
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
