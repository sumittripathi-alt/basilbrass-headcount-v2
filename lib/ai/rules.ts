import type { DietaryItem } from "../db/schema";

/**
 * Keyword rules for reading replies (English, Hindi in Latin script, Hinglish).
 * - Opt-out detection ALWAYS runs here, before and regardless of the AI.
 * - The rest is the fallback reader when Gemini is missing or fails.
 */

export type Intent = "yes" | "no" | "unclear" | "opt_out";
export type ReplyReading = {
  intent: Intent;
  /** People the guest is bringing (not counting the guest). */
  plusOnes: number;
  /** Dietary needs across the whole party, e.g. [{requirement:"Jain",count:1}]. */
  dietary: DietaryItem[];
  /** 0-100 */
  confidence: number;
  reason: string;
  readBy: "gemini" | "rules";
};

/** Removes the quoted earlier email, signatures and phone footers, leaving what the guest typed. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (/^On .{3,200}wrote:?$/i.test(t)) break;
    if (/^On .{3,120}$/i.test(t) && /wrote:?\s*$/i.test(lines[i + 1] ?? "")) break;
    // Sign-off line ("Regards," "Thanks,") and everything after it, so a surname like "Jain" isn't read as a diet.
    if (out.some((l) => l.trim()) && /^(regards|best|thanks|thank you|thanks and regards|cheers|warm regards|best regards|kind regards|sincerely|warmly|yours|dhanyavaad)[,!.]?\s*$/i.test(t)) break;
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(t)) break;
    if (/^From:\s.+/i.test(t) && out.length > 0) break;
    if (/^_{5,}$/.test(t)) break;
    if (/^--\s*$/.test(t)) break;
    if (/^Sent from my (iPhone|iPad|Android|phone|mobile|Samsung)/i.test(t)) break;
    if (/^Get Outlook for/i.test(t)) break;
    if (t.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

const OPT_OUT_RE = new RegExp(
  [
    String.raw`\bunsubscribe\b`,
    String.raw`\bstop (e-?mailing|mailing|sending|messaging|contacting|writing|bothering)\b`,
    String.raw`\bleave me alone\b`,
    String.raw`\b(please |pls |kindly )?remove me\b`,
    String.raw`\btake me off\b`,
    String.raw`\bdo ?n[o']t (e-?mail|contact|message|mail|write to|bother) me\b`,
    String.raw`\bdon'?t (e-?mail|contact|message|mail|bother) me\b`,
    String.raw`\bno more (e-?mails|mails|messages|reminders)\b`,
    String.raw`\bopt(ing)? out\b`,
    String.raw`\bstop\s*$`,
    String.raw`^\s*stop\b`,
    String.raw`\b(mail|email|message) (mat|na) (bhejo|bhejiye|karo|kariye)\b`,
    String.raw`\bmujhe (mat|na) (bhejo|bhejiye|pareshan karo)\b`,
    String.raw`\bpareshan (mat|na) karo\b`,
  ].join("|"),
  "i",
);

export function isOptOut(text: string): boolean {
  return OPT_OUT_RE.test(stripQuoted(text) || text);
}

const WORD_NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, couple: 2,
};
const num = (s: string): number | undefined => (/^\d+$/.test(s) ? Number(s) : WORD_NUM[s.toLowerCase()]);

const COMPANION =
  "wife|husband|spouse|partner|fianc[eé]e?|girlfriend|boyfriend|friend|colleague|son|daughter|mother|father|mom|mum|dad|brother|sister|mother-in-law|father-in-law|plus[- ]?one|guest|biwi|patni|pati|beta|beti|dost|maa|papa|bhai|behen";

/** How many people the guest is bringing, or null if they mention others without a number. */
export function extractPlusOnes(text: string): number | null {
  const t = text.toLowerCase();
  if (/\b(just me|only me|myself only|by myself|on my own|alone|solo|no plus[- ]?ones?|not bringing anyone|without (a )?(plus[- ]?one|guest)|akela|akeli|sirf main)\b/.test(t)) return 0;

  const plus = t.match(/\+\s*(\d{1,2})\b/);
  if (plus) return Number(plus[1]);
  const plusWord = t.match(/\bplus (two|three|four|five|\d{1,2})\b/);
  if (plusWord) return num(plusWord[1]) ?? null;
  if (/\bplus[- ]?one\b/.test(t)) return 1;

  const party = t.match(/\b(?:we(?:'ll| will)? be|party of|total of|table for|seats? for)\s+(\d{1,2}|two|three|four|five|six)\b/);
  if (party) return Math.max(0, (num(party[1]) ?? 1) - 1);
  if (/\b(both of us|the two of us|we both|hum dono|dono aayenge)\b/.test(t)) return 1;

  const companions = t.match(new RegExp(String.raw`\b(?:my|meri|mera|mere)\s+(?:${COMPANION})\b`, "g"));
  const bringing = /\b(bring|bringing|with|along|accompan|coming with|ke saath|ke sath|saath)\b/.test(t);
  const named = companions && bringing ? new Set(companions).size : 0;

  // "my husband and two kids" = 1 named + 2 counted
  const counted = t.match(/\b(\d{1,2}|a couple of|a|one|two|three|four|five|six)\s+(?:more\s+)?(guests?|people|persons?|others|friends|colleagues|kids|children|family members)\b/);
  if (counted) {
    const n = counted[1].startsWith("a couple") ? 2 : num(counted[1]);
    if (n !== undefined) return n + named;
  }
  if (named) return named;
  if (/\b(family|kids|children|parivaar|bacche|bachche)\b/.test(t) && bringing) return null;
  return 0;
}

const DIET_PATTERNS: [RegExp, string][] = [
  [/\bjain\b/i, "Jain"],
  [/\bvegan\b/i, "Vegan"],
  [/\begg(etarian| ?only)\b|\beggitarian\b/i, "Eggetarian"],
  [/\b(pure )?veg(etarian|gie|gy)?\b(?!.*\bnon[- ]?veg)|\bshakahari\b/i, "Vegetarian"],
  [/\bgluten|\bceliac|\bcoeliac/i, "Gluten-free"],
  [/\b(nut|peanut|cashew|almond|tree nut)s? ?(allerg|free)|\ballergic to (pea)?nuts\b/i, "Nut allergy"],
  [/\b(lactose|dairy)[- ]?(free|intoleran)|\bno dairy\b|\ballergic to (milk|dairy)\b/i, "Dairy-free"],
  [/\b(shellfish|seafood|prawn|shrimp|fish) ?(allerg|free)|\ballergic to (shellfish|seafood|prawns?|fish)\b/i, "Seafood allergy"],
  [/\bhalal\b/i, "Halal"],
  [/\bkosher\b/i, "Kosher"],
  [/\bdiabetic|\bsugar[- ]free|\bno sugar\b/i, "Diabetic"],
  [/\bno onion|\bno garlic|without onion/i, "No onion or garlic"],
];

export function extractDietary(text: string, partySize: number): DietaryItem[] {
  const t = text.replace(/\bnon[- ]?veg(etarian)?\b/gi, " ");
  if (/\bno (dietary|diet|food) (restrictions?|requirements?|preferences?|needs?)\b|\b(eat|eats) (anything|everything)\b/i.test(t) && !DIET_PATTERNS.some(([re]) => re.test(t.replace(/\bno (dietary|diet|food)[^.]*/gi, "")))) return [];
  const found: DietaryItem[] = [];
  let tagged = false;
  for (const [re, label] of DIET_PATTERNS) {
    if (label === "Vegetarian" && found.some((f) => f.requirement === "Vegan" || f.requirement === "Jain" || f.requirement === "Eggetarian")) continue;
    if (re.test(t)) {
      const everyone = /\b(both|all of us|we are|we're|we all|everyone|hum (sab|dono))\b/i.test(t);
      found.push({ requirement: label, count: everyone ? Math.max(partySize, 1) : 1 });
      tagged = true;
    }
  }
  return tagged ? found : [];
}

const MAYBE_RE =
  /\b(maybe|may be|might|not sure|unsure|let me (check|see|confirm|get back)|will (let you know|confirm|check|get back)|tentative(ly)?|possibly|perhaps|depends|50[-/ ]?50|try (to|my best)|hopefully|i'?ll see|can'?t say|shayad|dekhte hain|dekhta hu|dekhti hu|pakka nahi|confirm (karunga|karungi|karta|karti))\b/i;
const NO_RE =
  /\b(can'?t|cannot|can not|won'?t|will not|unable|not (be )?(able|coming|attending|joining|available|make it)|decline|declining|regret(fully)?|sadly|unfortunately|have to miss|will miss|count me out|out of (town|station)|(i'?m|i am|we'?re|we are|will be) (travell?ing|away|abroad|out)|nahi aa|nahin aa|nahi aaunga|nahi aaungi|nahi aa paunga|nahi aa paungi|nahi ho payega|mushkil hai)\b|^\s*(no|nope|nah|nahi|nahin)\b/i;
const YES_RE =
  /\b(yes|yeah|yep|yup|sure|definitely|absolutely|of course|count me in|i'?ll be there|will be there|we'?ll be there|i will come|will come|will attend|i'?ll attend|i'?ll come|i am coming|i'?m coming|we'?re coming|attending|confirmed?|happy to (come|join|attend)|delighted|would love to|see you there|looking forward|i'?m in|accept|coming with|(i'?ll|i will|will|i am|i'?m|we'?ll|we will) (be )?bring(ing)?|haan|haanji|ha ji|bilkul|zaroor|aaunga|aaungi|aa raha|aa rahi|aa rahe|aayenge|pakka)\b|^\s*(y|ok|okay|ya|yah)\s*[.!]*\s*$/i;

/** Removes the guest's own name so a surname like "Jain" isn't read as a dietary need. */
export function removeName(text: string, name?: string | null): string {
  if (!name) return text;
  let out = text;
  for (const part of name.split(/\s+/).filter((p) => p.length >= 3)) {
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\b${escaped}\\b`, "gi"), " ");
  }
  return out;
}

export function readWithRules(raw: string, opts: { afterClarify?: boolean; guestName?: string | null } = {}): ReplyReading {
  const text = stripQuoted(raw) || raw.trim();
  const base = { readBy: "rules" as const };
  if (!text) return { ...base, intent: "unclear", plusOnes: 0, dietary: [], confidence: 30, reason: "The reply was empty." };
  if (isOptOut(text)) return { ...base, intent: "opt_out", plusOnes: 0, dietary: [], confidence: 95, reason: "Asked not to be contacted." };

  const cleaned = text.replace(/\bno (dietary|diet|food|special)[^.,;\n]*/gi, " ").replace(/\bnon[- ]?veg\b/gi, " ");
  const maybe = MAYBE_RE.test(cleaned);
  const no = NO_RE.test(cleaned);
  const yes = YES_RE.test(cleaned);

  if (no && !yes && !maybe) return { ...base, intent: "no", plusOnes: 0, dietary: [], confidence: 80, reason: "Said they can't come." };
  if (maybe) return { ...base, intent: "unclear", plusOnes: 0, dietary: [], confidence: 70, reason: "The reply is tentative (e.g. maybe / let me check)." };
  if (yes && no) {
    // "I said yes earlier but can't come now": the later statement wins when it's a change of mind.
    const changedMind = /\b(but|now|actually|something came up|unfortunately|sorry)\b/i.test(cleaned) && cleaned.search(NO_RE) > cleaned.search(YES_RE);
    if (changedMind) return { ...base, intent: "no", plusOnes: 0, dietary: [], confidence: 65, reason: "Changed their mind: can't come now." };
    return { ...base, intent: "unclear", plusOnes: 0, dietary: [], confidence: 40, reason: "The reply says both yes and no." };
  }
  if (yes) {
    const plusOnes = extractPlusOnes(text);
    if (plusOnes === null)
      return { ...base, intent: "unclear", plusOnes: 0, dietary: [], confidence: 60, reason: "Coming, but didn't say how many people they're bringing." };
    return { ...base, intent: "yes", plusOnes, dietary: extractDietary(removeName(text, opts.guestName), plusOnes + 1), confidence: 75, reason: "Said they're coming." };
  }
  return { ...base, intent: "unclear", plusOnes: 0, dietary: [], confidence: 40, reason: opts.afterClarify ? "Still not a clear yes or no." : "Not a clear yes or no." };
}

const CANON: [RegExp, string][] = [
  [/^jain/i, "Jain"],
  [/^vegan/i, "Vegan"],
  [/egg/i, "Eggetarian"],
  [/^(pure )?veg(etarian|gie)?$|^vegetarian/i, "Vegetarian"],
  [/gluten|celiac|coeliac/i, "Gluten-free"],
  [/nut/i, "Nut allergy"],
  [/lactose|dairy|milk/i, "Dairy-free"],
  [/shellfish|seafood|prawn|shrimp|fish/i, "Seafood allergy"],
  [/halal/i, "Halal"],
  [/kosher/i, "Kosher"],
  [/diabet|sugar/i, "Diabetic"],
  [/onion|garlic/i, "No onion or garlic"],
];

/** Same requirement, same label: "veg", "pure veg", "VEGETARIAN" all become "Vegetarian". */
export function canonicalDietary(label: string): string | null {
  const s = label.trim().replace(/\s+/g, " ");
  if (!s || /^(none|no|n\/a|na|nil|nothing|no requirement|no restrictions?|non[- ]?veg(etarian)?|anything)$/i.test(s)) return null;
  for (const [re, canon] of CANON) if (re.test(s)) return canon;
  const t = s.slice(0, 40);
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

export function mergeDietary(items: DietaryItem[], partySize: number): DietaryItem[] {
  const map = new Map<string, number>();
  for (const it of items) {
    const label = canonicalDietary(it.requirement);
    if (!label) continue;
    const c = Math.max(1, Math.min(Math.round(it.count || 1), Math.max(partySize, 1)));
    map.set(label, Math.min((map.get(label) ?? 0) + c, Math.max(partySize, 1)));
  }
  return [...map.entries()].map(([requirement, count]) => ({ requirement, count }));
}
