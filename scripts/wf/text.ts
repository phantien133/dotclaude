// Deterministic text helpers that v3 asked the model to do "in its head".

export function slugify(s: string, max: number): string {
  const slug = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max);
  const dash = cut.lastIndexOf('-');
  return (dash > max / 2 ? cut.slice(0, dash) : cut).replace(/-+$/g, '');
}

/** `<ID>-<slug≤25>` for tracked issues, `<slug≤40>` for free titles. */
export function taskSlug(title: string, issueId: string | null): string {
  if (issueId !== null && issueId.trim() !== '') {
    const id = issueId.trim().replace(/^#/, '').replace(/[^A-Za-z0-9-]/g, '-');
    const s = slugify(title, 25);
    return s === '' ? id : `${id}-${s}`;
  }
  const s = slugify(title, 40);
  if (s === '') throw new Error('title produces an empty slug');
  return s;
}

const UI_SIGNALS =
  /\bUI\b|\bscreens?\b|\bpages?\b|\bdesign\b|\bcomponents?\b|\bbuttons?\b|\bforms?\b|\bmodal\b|\bdialog\b|\blayout\b|\bfrontend\b|\bstyles?\b|\bCSS\b|figma\.com|\bicons?\b|\bsidebar\b|\bnavbar\b/i;
const BACKEND_ONLY =
  /\bAPI\b|\bendpoints?\b|\bmigrations?\b|\bcron\b|\bqueues?\b|\bwebhooks?\b|\bschema\b|\bdatabase\b|\bDB\b|\bprisma\b|\bresolvers?\b|\bmutation\b(?! UI)|\bjobs?\b|\bworkers?\b/i;
const FIGMA_URL = /https?:\/\/(?:www\.)?figma\.com\/[^\s)>\]]+/i;

export interface UiDetection {
  has_ui: boolean | 'unknown';
  figma_url: string | null;
}

export function detectUi(text: string): UiDetection {
  const figma = FIGMA_URL.exec(text)?.[0] ?? null;
  if (figma !== null) return { has_ui: true, figma_url: figma };
  const ui = UI_SIGNALS.test(text);
  const be = BACKEND_ONLY.test(text);
  if (ui && !be) return { has_ui: true, figma_url: null };
  if (be && !ui) return { has_ui: false, figma_url: null };
  return { has_ui: 'unknown', figma_url: null };
}

export function intakeGateMessage(d: UiDetection): string {
  const lines = ['Confirm before planning:', '1. Is the title correct?'];
  if (d.has_ui === true && d.figma_url !== null) {
    lines.push(`2. Figma design detected: ${d.figma_url}. Is it the right one? Paste the correct URL if not.`);
  } else if (d.has_ui === true) {
    lines.push('2. UI changes detected. Paste a Figma URL, or reply "no Figma".');
  } else if (d.has_ui === false) {
    lines.push('2. This looks backend-only. Confirm it, or say that UI is involved.');
  } else {
    lines.push('2. Does this task include UI or frontend changes? (yes + Figma URL / no)');
  }
  lines.push('3. Any extra constraints? Reply in chat, then run /w-task.');
  return lines.join('\n');
}

export function tail(s: string, lines: number): string {
  const all = s.trimEnd().split('\n');
  return all.slice(Math.max(0, all.length - lines)).join('\n');
}
