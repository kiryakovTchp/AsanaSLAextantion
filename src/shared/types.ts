export type SLASection = { name: string; days: number | null };

export type SettingsV1 = {
  schemaVersion: 1;
  pat?: string;
  slaSections: SLASection[];
  warnThresholdPercent: number; // e.g., 80
  okColor: string; // e.g., "#22c55e"
  warnColor: string; // e.g., "#f59e0b"
  overdueColor: string; // e.g., "#ef4444"
  uiLanguage?: "auto" | "ru" | "en"; // default "auto"
  // If provided and non-empty, only these Asana project IDs are processed
  allowedProjectIds?: string[];
};

export type TaskStory = {
  created_at: string;
  type: string;
  text: string;
};

export type StorageShape = Partial<SettingsV1> & {
  schemaVersion?: number;
};


