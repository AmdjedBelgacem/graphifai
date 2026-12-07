"use client";

import { useEffect, useRef, useState, useCallback } from "react";

export interface TrainingProgressEvent {
  step: string;
  progress: number;
  message: string;
  metrics?: Record<string, number>;
  error?: string;
}

export function useTrainingProgress(modelId: string | null) {
  const [progress, setProgress] = useState<TrainingProgressEvent | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!modelId) return;

    const baseUrl = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
    const es = new EventSource(`${baseUrl}/workspaces/progress/${modelId}`);
    eventSourceRef.current = es;
    setConnected(true);

    es.onmessage = (event) => {
      try {
        const data: TrainingProgressEvent = JSON.parse(event.data);
        setProgress(data);
        if (data.error) setError(data.error);
      } catch {
        // ignore malformed events
      }
    };

    es.onerror = () => {
      setConnected(false);
      es.close();
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [modelId]);

  const close = useCallback(() => {
    eventSourceRef.current?.close();
    setConnected(false);
  }, []);

  return { progress, connected, error, close };
}
