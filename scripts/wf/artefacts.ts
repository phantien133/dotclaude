import { z } from 'zod';

// Structured artefacts the model writes and the engine parses. Prose stays in the
// matching .md files; gates read only these.

export const UiResultSchema = z
  .object({
    assets_pending: z.array(z.string()).default([]),
    parity: z.enum(['PASS', 'FAIL', 'NOT_RUN']),
    reason: z.string().optional(),
  })
  .strict();
export type UiResult = z.infer<typeof UiResultSchema>;

export const BrowserResultSchema = z
  .object({
    verdict: z.enum(['verified', 'not_applicable', 'unavailable', 'contended', 'error']),
    notes: z.string().default(''),
    screenshots: z.array(z.string()).default([]),
  })
  .strict();
export type BrowserResult = z.infer<typeof BrowserResultSchema>;

export const FindingSchema = z
  .object({
    id: z.string().min(1),
    severity: z.enum(['blocker', 'major', 'minor']),
    title: z.string().min(1),
    status: z.enum(['open', 'fixed', 'wontfix']).default('open'),
    requirement: z.string().optional(),
  })
  .strict();

export const AcceptanceResultSchema = z
  .object({
    iteration: z.number().int().min(1),
    requirements: z
      .array(
        z
          .object({
            id: z.string().min(1),
            text: z.string().min(1),
            status: z.enum(['met', 'partial', 'unmet', 'not_verifiable']),
            evidence: z.string().default(''),
          })
          .strict(),
      )
      .min(1, 'acceptance.json must list at least one requirement'),
    findings: z.array(FindingSchema).default([]),
    visual: z
      .object({ verdict: z.enum(['PASS', 'FAIL', 'NOT_RUN']), reason: z.string().default('') })
      .strict()
      .default({ verdict: 'NOT_RUN', reason: 'not requested' }),
  })
  .strict();
export type AcceptanceResult = z.infer<typeof AcceptanceResultSchema>;

export function openSevere(r: AcceptanceResult): z.infer<typeof FindingSchema>[] {
  return r.findings.filter((f) => f.status === 'open' && (f.severity === 'blocker' || f.severity === 'major'));
}
