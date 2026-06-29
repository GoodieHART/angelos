// Lepton Relay — shared type definitions

export interface ContentItem {
  id: string;
  title: string;
  type: string;
  size: number;
  price: string;
  path: string;
  views: number;
  revenue: string;
}

export interface PaymentEvent {
  timestamp: number;
  content_id: string;
  payer: string;
  amount: string;
  status: 'completed' | 'pending' | 'failed';
}

export interface AgentDecision {
  timestamp: number;
  content_id: string;
  decision: 'increase' | 'decrease' | 'maintain';
  signals: Record<string, number>;
  reasoning: string;
  evaluation?: {
    rating: 'good' | 'neutral' | 'poor';
    price_elasticity: number;
    confidence: 'high' | 'medium' | 'low';
  };
}

// ---------------------------------------------------------------------------
// Archangelos — node registry & task dispatch types
// ---------------------------------------------------------------------------

export interface NodeInfo {
  node_id: string;
  ip: string;
  capabilities: string[];
  last_seen: number;
  tasks_completed: number;
  wages_earned: string;
}

export interface Task {
  task_id: string;
  url: string;
  route: string;
  created_at: number;
  status: 'pending' | 'in_progress' | 'completed' | 'timed_out';
}

export interface TaskResult {
  task_id: string;
  raw_data: string;
  status_code: number;
  fetch_time_ms: number;
  submitted_at: number;
}

export interface FeedCache {
  data: string;
  fetched_at: number;
  ttl_ms: number;
}
