export interface UserPreferences {
  timezone?: string; // IANA zone name
  notifications?: Record<string, boolean>;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  isActive: boolean;
  isVerified: boolean;
  llmBaseUrl?: string | null;
  llmModel?: string | null;
  llmApiKeySet?: boolean;
  preferences?: UserPreferences;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  workspaceType: "public" | "private";
  ownerId: string;
  memberCount: number;
  role?: string;
}

export interface Dataset {
  id: string;
  name: string;
  originalFilename: string;
  fileFormat: string;
  fileSizeBytes: number;
  rowCount: number | null;
  columnCount: number | null;
  status: "pending" | "running" | "completed" | "failed";
  isTraining: boolean;
}

export interface MLModel {
  id: string;
  name: string;
  version: number;
  algorithm: string;
  task: "regression" | "classification";
  targetColumn: string;
  metrics: Record<string, number>;
  status: "pending" | "running" | "completed" | "failed";
  isDeployed: boolean;
  bestModelName?: string;
  ensembleModels?: string[];
  automlDetails?: {
    engine: string;
    best_model: string;
    num_models_tried: number;
    leaderboard?: Array<Record<string, unknown>>;
    time_budget: number;
  };
  dateColumn?: string | null;
  forecastHorizon?: number | null;
}

export interface DatasetVersion {
  id: string;
  datasetId: string;
  versionNumber: number;
  fileFormat: string;
  fileSizeBytes: number | null;
  rowCount: number | null;
  columnCount: number | null;
  columnsMeta: any;
  hashSha256: string | null;
  changeSummary: string | null;
  createdAt: string;
}

export interface VersionDiff {
  versionA: number;
  versionB: number;
  rowCountChanged: number | null;
  columnCountChanged: number | null;
  columnsAdded: string[];
  columnsRemoved: string[];
  columnsChanged: string[];
  profileChanges: Record<string, { before: any; after: any }>;
}

export interface Notification {
  id: string;
  workspaceId: string;
  userId: string;
  type: "training_complete" | "prediction_ready" | "dataset_processed" | "member_joined";
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
}

export interface PipelineSchedule {
  id: string;
  model_id: string;
  name: string;
  schedule_type: "training" | "prediction" | "drift";
  cron_expression: string;
  config: Record<string, unknown>;
  is_active: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  error_message: string | null;
  created_at: string;
}

export interface Prediction {
  id: string;
  inputData: Record<string, unknown>;
  outputData: Record<string, unknown>;
  confidence: number | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    offset: number;
    limit: number;
  };
}
