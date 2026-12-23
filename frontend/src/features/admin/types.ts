/** Response of GET /api/admin/usage (backend/app/api/routes/admin.py). */

export interface DailyUsage {
  day: string;
  calls: number;
  active_users: number;
  labels: number;
  succeeded: number;
  failed: number;
}

export interface AccountOption { id: number; username: string; active: boolean }
export interface AccountDay { day: string; user_id: number | null; calls: number }
export interface RecentMix { event: string; week: number; month: number }

export interface FeatureUsage {
  event: string;
  calls: number;
  succeeded: number;
  failed: number;
  server_errors: number;
  p95: number | null;
  median: number | null;
}

export interface UserUsage {
  id: number;
  username: string;
  calls: number;
  failed: number;
  imports: number;
  template_actions: number;
  pdfs: number;
  forecasts: number;
  last_at: string;
}

export interface EventRecord {
  recorded_at: string;
  username: string | null;
  event: string;
  status: number | null;
  duration_ms?: number | null;
}

export interface TemplateUsage { template_key: string; vendor?: string | null; name?: string | null; labels: number }
export interface HourlyUsage { weekday: number; hour: number; calls: number }
export interface CalendarDay { day: string; labels: number }

/** The three figures compared with the previous period. */
export type TrendKey = 'active_users' | 'calls' | 'labels';

export interface AdminUsage {
  range_start: string;
  range_end: string;
  accounts: AccountOption[];
  enabled_accounts: number;
  active_users: number;
  calls: number;
  failed: number;
  labels: number;
  untracked_labels: number;
  templates: number;
  open_tickets: number;
  previous: Record<TrendKey, number> | null;
  template_usage: TemplateUsage[];
  hourly: HourlyUsage[];
  errors: EventRecord[];
  checked_at: string;
  last_hour: { calls: number; server_errors: number };
  last_pdf: string | null;
  p95: number | null;
  account_days: AccountDay[];
  recent_mix: RecentMix[];
  features: FeatureUsage[];
  daily: DailyUsage[];
  label_calendar: CalendarDay[];
  users: UserUsage[];
  recent: EventRecord[];
}
