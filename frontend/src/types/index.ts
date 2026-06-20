export interface User {
  id: string;
  email: string;
  display_name: string;
  avatar_url?: string;
  is_active: boolean;
  is_superuser: boolean;
  created_at: string;
  updated_at: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  description?: string;
  workspace_type: "public" | "private";
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  id: string;
  user_id: string;
  workspace_id: string;
  role: "owner" | "admin" | "modeler" | "analyst" | "viewer";
  joined_at: string;
  user?: User;
}

export interface Dataset {
  id: string;
  workspace_id: string;
  uploader_id: string;
  name: string;
  original_filename: string;
  file_format: string;
  file_size_bytes: number;
  row_count?: number;
  column_count?: number;
  is_training: boolean;
  status: "pending" | "running" | "completed" | "failed";
  created_at: string;
  updated_at: string;
}

export interface ModelRecord {
  id: string;
  workspace_id: string;
  name: string;
  version: number;
  task: "regression" | "classification";
  target_column: string;
  algorithm: string;
  metrics: Record<string, number>;
  is_deployed: boolean;
  status: "pending" | "running" | "completed" | "failed";
  created_at: string;
  updated_at: string;
}

export interface PredictionBatch {
  id: string;
  model_id: string;
  name?: string;
  row_count?: number;
  status: "pending" | "running" | "completed" | "failed";
  created_at: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    offset: number;
    limit: number;
  };
}

export interface ApiError {
  detail: string;
  code?: string;
}
