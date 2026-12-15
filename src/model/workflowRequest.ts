import { z } from "zod";
import { idSchema } from "./ids";

/**
 * In-app workflow requests created by automation rules: structured update forms
 * and sequential or parallel approval requests.
 */

export const WORKFLOW_REQUEST_KINDS = ["update", "approval"] as const;
export type WorkflowRequestKind = (typeof WORKFLOW_REQUEST_KINDS)[number];

export const WORKFLOW_REQUEST_STATUSES = ["pending", "completed", "approved", "rejected"] as const;
export type WorkflowRequestStatus = (typeof WORKFLOW_REQUEST_STATUSES)[number];

export const APPROVAL_DECISIONS = ["approved", "rejected"] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export const APPROVAL_MODES = ["sequential", "parallel"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const ApprovalDecisionEntrySchema = z
  .object({
    approver: z.string().min(1),
    decision: z.enum(APPROVAL_DECISIONS),
    comment: z.string().default(""),
    at: z.number().int(),
  })
  .strict();

export type ApprovalDecisionEntry = z.infer<typeof ApprovalDecisionEntrySchema>;

export const WorkflowRequestSchema = z
  .object({
    id: idSchema("workflowRequest"),
    kind: z.enum(WORKFLOW_REQUEST_KINDS),
    status: z.enum(WORKFLOW_REQUEST_STATUSES).default("pending"),
    ruleId: z.string().min(1),
    ruleName: z.string().min(1),
    rowId: z.string().min(1),
    rowLabel: z.string().default(""),
    createdAt: z.number().int(),
    resolvedAt: z.number().int().nullable().default(null),
    message: z.string().min(1),
    recipients: z.array(z.string().min(1)).default([]),
    columnIds: z.array(z.string().min(1)).default([]),
    submittedValues: z.record(z.string(), z.unknown()).optional(),
    mode: z.enum(APPROVAL_MODES).optional(),
    outcomeColumnId: z.string().min(1).optional(),
    approvedValue: z.string().optional(),
    rejectedValue: z.string().optional(),
    lockOnApprove: z.boolean().optional(),
    decisions: z.array(ApprovalDecisionEntrySchema).default([]),
    responseComment: z.string().default(""),
  })
  .strict();

export type WorkflowRequest = z.infer<typeof WorkflowRequestSchema>;

/**
 * Compute current aggregate outcome and next pending approver (if any) from
 * recorded approval decisions and recipient order.
 */
export function evaluateApprovalOutcome(req: WorkflowRequest): {
  status: "pending" | "approved" | "rejected";
  nextApprover: string | null;
} {
  if (req.decisions.some((d) => d.decision === "rejected")) {
    return { status: "rejected", nextApprover: null };
  }
  const decided = new Set(
    req.decisions
      .filter((d) => d.decision === "approved")
      .map((d) => d.approver.trim().toLowerCase()),
  );
  const next = req.recipients.find((person) => !decided.has(person.trim().toLowerCase())) ?? null;
  if (req.recipients.length > 0 && next === null) {
    return { status: "approved", nextApprover: null };
  }
  return { status: "pending", nextApprover: next };
}
