import { z } from 'zod';

export type GuideScreenId =
  | 'home'
  | 'charge'
  | 'send'
  | 'pockets'
  | 'history'
  | 'cash';

export type GuideStatus = 'idle' | 'recording' | 'thinking' | 'speaking' | 'error';

export type GuideSource = 'local' | 'ollama' | 'local_fallback';

export interface GuideConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface PendingFill {
  field: string;
  newValue: string;
  previousValue: string;
}

export interface AppliedFill {
  field: string;
  newValue: string;
  previousValue: string;
}

export interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FieldHandler {
  getValue: () => string;
  setValue: (v: string) => void;
}

export interface GuideState {
  isOpen: boolean;
  screenId: GuideScreenId;
  allowedTargets: string[];
  allowedFields: string[];
  isExternalProtectedView: boolean;
  status: GuideStatus;
  activePointerTargetId: string | null;
  latestRequestId: number;
  responseText: string | null;
  transcript: string | null;
  clarificationPrompt: string | null;
  pendingFill: PendingFill | null;
  lastAppliedFill: AppliedFill | null;
  source: GuideSource;
  conversationHistory: GuideConversationTurn[];
  suggestedReplies: string[];
  navigateRoute?: string | null;
  handsFreeMode: boolean;
}

export const GuideActionSchema = z.object({
  type: z.enum(['highlight', 'fill', 'explain', 'ask_clarification', 'navigate']),
  targetId: z.string().optional(),
  route: z.string().optional(),
  fillFields: z.record(z.string(), z.string()).optional(),
});

export const GuideBackendResponseSchema = z.object({
  reply: z.string().min(1).optional(),
  responseText: z.string().min(1).optional(),
  transcript: z.string().nullable().optional(),
  highlightTargetId: z.string().nullable().optional(),
  pointerTargetId: z.string().nullable().optional(),
  navigateRoute: z.string().nullable().optional(),
  suggestedReplies: z.array(z.string()).optional(),
  suggestedFields: z.record(z.string(), z.string()).optional(),
  pendingFill: z
    .object({
      field: z.string(),
      value: z.string(),
    })
    .nullable()
    .optional(),
  actions: z.array(GuideActionSchema).optional(),
  needsClarification: z.boolean().optional().default(false),
  clarificationQuestion: z.string().nullable().optional(),
  clarificationPrompt: z.string().nullable().optional(),
  source: z.enum(['local', 'server', 'ollama', 'local_fallback']).optional(),
});

export type GuideBackendResponse = z.infer<typeof GuideBackendResponseSchema>;

export interface NormalizedGuideReply {
  responseText: string;
  transcript: string | null;
  pointerTargetId: string | null;
  navigateRoute?: string | null;
  suggestedReplies?: string[];
  suggestedFill: { field: string; newValue: string } | null;
  clarificationPrompt: string | null;
  source: GuideSource;
}
