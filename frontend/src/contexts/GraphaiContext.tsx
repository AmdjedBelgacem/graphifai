"use client";

import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

export interface GraphaiElementContext {
  type: "model_card" | "dataset_card" | "prediction_batch";
  label: string;
  data: Record<string, any>;
  page: string;
  slug: string;
}

export interface GraphaiChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

interface GraphaiContextValue {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  togglePanel: () => void;
  activeContext: GraphaiElementContext | null;
  setContext: (ctx: GraphaiElementContext | null) => void;
  messages: GraphaiChatMessage[];
  addMessage: (msg: GraphaiChatMessage) => void;
  setMessages: (msgs: GraphaiChatMessage[]) => void;
  clearChat: () => void;
  loading: boolean;
  setLoading: (loading: boolean) => void;
  error: string | null;
  setError: (error: string | null) => void;
}

const GraphaiContext = createContext<GraphaiContextValue | null>(null);

export function GraphaiProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeContext, setActiveContext] = useState<GraphaiElementContext | null>(null);
  const [messages, setMessages] = useState<GraphaiChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const togglePanel = useCallback(() => setIsOpen((prev) => !prev), []);

  const setContext = useCallback((ctx: GraphaiElementContext | null) => {
    setActiveContext(ctx);
    if (ctx) setIsOpen(true);
  }, []);

  const addMessage = useCallback((msg: GraphaiChatMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const clearChat = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return (
    <GraphaiContext.Provider
      value={{
        isOpen,
        setIsOpen,
        togglePanel,
        activeContext,
        setContext,
        messages,
        addMessage,
        setMessages,
        clearChat,
        loading,
        setLoading,
        error,
        setError,
      }}
    >
      {children}
    </GraphaiContext.Provider>
  );
}

export function useGraphai(): GraphaiContextValue {
  const ctx = useContext(GraphaiContext);
  if (!ctx) {
    return {
      isOpen: false,
      setIsOpen: () => {},
      togglePanel: () => {},
      activeContext: null,
      setContext: () => {},
      messages: [],
      addMessage: () => {},
      setMessages: () => {},
      clearChat: () => {},
      loading: false,
      setLoading: () => {},
      error: null,
      setError: () => {},
    };
  }
  return ctx;
}
