// Shapes exchanged between the CRM API and the browser. Dates travel as ISO strings.
import type { TrialInfo, TrialState } from "@/lib/lms/trial-rules";

export type MsgStatus = "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED" | "INBOUND";
export type StageKind = "INBOX" | "OPEN" | "WON" | "LOST";

export interface MessageDTO {
  id: string;
  out: boolean;
  type: string;
  text: string | null;
  fileName: string | null;
  hasFile: boolean;
  status: MsgStatus;
  errorText: string | null;
  authorName: string | null;
  sentAt: string;
  isEdited: boolean;
  isDeleted: boolean;
}

export interface ChatSummary {
  unread: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  lastMessageOut: boolean;
  lastMessageStatus: MsgStatus | null;
}

export interface LeadCardDTO {
  id: string;
  number: number;
  name: string;
  budget: number;
  stageId: string;
  activityAt: string;
  responsibleName: string | null;
  tags: string[];
  /** Earliest unfinished follow-up; null = no task. */
  nextTaskAt: string | null;
  /** Set on a card shown in «Неразобранное» for a closed deal whose client has written again. */
  returned?: { kind: "WON" | "LOST"; stageName: string } | null;
  /** Where the person stands with their theory group (offline course only), for the patch on the card. */
  study?: { state: "LOOKING" | "WAITING" | "STUDYING" | "PAUSED"; text: string | null } | null;
  /** The deal's current trial, for the patch on the card. */
  trial?: { state: TrialState; startsAt: string; reschedules: number; noShowReason?: string | null } | null;
  contact: { id: string; name: string; phone: string | null } & ChatSummary;
}

export interface StageDTO { id: string; name: string; color: string; kind: StageKind; position: number }
export interface BoardStageDTO extends StageDTO { count: number; sum: number; leads: LeadCardDTO[]; hasMore: boolean }
export interface BoardDTO {
  stages: BoardStageDTO[];
  reasons: { id: string; name: string }[];
  users: { id: string; name: string }[];
  me: { id: string; name: string };
}

export interface LeadEventDTO { id: string; kind: string; text: string; authorName: string | null; createdAt: string }
export interface LeadTaskDTO { id: string; text: string; dueAt: string; doneAt: string | null; result: string | null; assigneeName: string | null }

export interface LeadFullDTO {
  lead: {
    id: string; number: number; name: string; budget: number; tags: string[]; stageId: string;
    responsibleId: string | null; lossReasonId: string | null; closedAt: string | null; createdAt: string;
  };
  contact: { id: string; name: string; phone: string | null; chatType: string; lastInboundAt: string | null; studentId: string | null; unread: number; /** A closed client wrote and nobody has answered or dismissed it yet. */ attention: boolean };
  /** Who the deal is about: the contact, or somebody they bring along (then `other`). */
  person: { studentId: string | null; name: string; other: boolean };
  /** The deal's current trial (the latest entry of its reschedule chain). */
  trial: TrialInfo | null;
  events: LeadEventDTO[];
  tasks: LeadTaskDTO[];
  messages: MessageDTO[];
  hasMoreMessages: boolean;
  /** The order made on this deal (latest one that is not cancelled, else the latest cancelled). */
  order: {
    id: string; packageName: string | null; contents: string; amount: number; paid: number; due: number;
    status: "CANCELLED" | "UNPAID" | "PREPAID" | "PAID"; discountPct: number;
    /** «Доплатит до»: what to say about the debt's promised day, and whether that day has come or passed. */
    dueText: string; dueUrgent: boolean;
    cert: { status: "NONE" | "WAIT_PAYMENT" | "TO_LAUNCH" | "IN_PROGRESS" | "READY" | "RECEIVED"; daysLeft: number | null };
  } | null;
  /** The same client's other deals. */
  otherLeads: { id: string; number: number; name: string; stageName: string; closed: boolean }[];
  /** This deal is closed and the client has no open one: «Новая сделка» is offered. */
  canRenew: boolean;
  /** This open deal has an order and the client has no other deal without one: a second, unrelated purchase can get its own deal. */
  canAddDeal: boolean;
  /** False until Wazzup is connected in the settings. */
  connected: boolean;
}

export interface ChatRowDTO extends ChatSummary {
  contactId: string;
  name: string;
  phone: string | null;
  leadId: string | null;
  stageName: string | null;
  stageColor: string | null;
  /** Set when the row matched a search by message text. */
  snippet?: string | null;
}

/** One unfinished follow-up in the «Задачи» view, with the deal it belongs to. */
export interface TaskRowDTO {
  id: string;
  text: string;
  dueAt: string;
  assigneeId: string | null;
  assigneeName: string | null;
  leadId: string;
  leadNumber: number;
  leadName: string;
  contactName: string;
  stageName: string;
  stageColor: string;
}
