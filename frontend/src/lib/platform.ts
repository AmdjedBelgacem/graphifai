"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";

/** What this deployment can do (GET /platform). Locally everything is on and uncapped; the hosted
 * test deployment (Vercel + Supabase) caps job budgets, turns schedules and live progress off, and
 * sends uploads straight to storage. */
export interface Platform {
  hosted: boolean;
  limits: {
    train_time_budget_max: number;
    competition_time_budget_max: number;
    competition_folds_max: number;
    upload_mb_max: number;
    job_seconds_max: number | null;
  };
  features: {
    schedules: boolean;
    live_progress: boolean;
    direct_upload: boolean;
    pretrained_networks: boolean;
  };
}

/** Until /platform answers: the local defaults. */
export const LOCAL_PLATFORM: Platform = {
  hosted: false,
  limits: {
    train_time_budget_max: 1800,
    competition_time_budget_max: 2700,
    competition_folds_max: 10,
    upload_mb_max: 500,
    job_seconds_max: null,
  },
  features: { schedules: true, live_progress: true, direct_upload: false, pretrained_networks: true },
};

let pending: Promise<Platform> | null = null;

export function getPlatform(): Promise<Platform> {
  if (!pending) {
    pending = apiClient.get<Platform>("/platform").catch((err) => {
      pending = null;
      throw err;
    });
  }
  return pending;
}

export function usePlatform(): Platform {
  const { data } = useQuery({ queryKey: ["platform"], queryFn: getPlatform, staleTime: Infinity, gcTime: Infinity });
  return data ?? LOCAL_PLATFORM;
}
