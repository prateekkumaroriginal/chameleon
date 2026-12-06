import type { CSSRule } from "@/types/rule";
import type { Palette } from "@/types/palette";
import { PALETTES_STORAGE_KEY, STORAGE_KEY } from "@/config";
import { generateId } from "@/lib/id";
import { domainMatches } from "@/lib/domain";
import { getAllPalettes, writeAllPalettes } from "@/services/paletteService";

export async function getAllRules(): Promise<CSSRule[]> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return (result[STORAGE_KEY] as CSSRule[] | undefined) ?? [];
}

/** Writes the whole list. Only call while holding the rules lock. */
async function writeAllRules(rules: CSSRule[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: rules });
}

export type RulesUpdate<T> = { rules?: CSSRule[]; result: T };

/**
 * Reads, changes and writes the rules inside a lock shared by every extension page and the
 * service worker, so an agent's write and a UI save can't overwrite each other.
 * Return no `rules` to skip the write. A thrown error saves nothing.
 */
export async function updateAllRules<T>(update: (rules: CSSRule[]) => RulesUpdate<T>): Promise<T> {
  return await navigator.locks.request(STORAGE_KEY, async () => {
    const next = update(await getAllRules());
    if (next.rules) await writeAllRules(next.rules);
    return next.result;
  });
}

export type ItemsUpdate<T> = { rules?: CSSRule[]; palettes?: Palette[]; result: T };

/** Changes rules and palettes together, holding both locks. Locks are always taken rules first. */
export async function updateRulesAndPalettes<T>(
  update: (rules: CSSRule[], palettes: Palette[]) => ItemsUpdate<T>
): Promise<T> {
  return await navigator.locks.request(STORAGE_KEY, () =>
    navigator.locks.request(PALETTES_STORAGE_KEY, async () => {
      const [rules, palettes] = await Promise.all([getAllRules(), getAllPalettes()]);
      const next = update(rules, palettes);
      if (next.rules) await writeAllRules(next.rules);
      if (next.palettes) await writeAllPalettes(next.palettes);
      return next.result;
    })
  );
}

function changeRule(
  id: string,
  change: (rule: CSSRule) => CSSRule
): Promise<CSSRule | undefined> {
  return updateAllRules((all) => {
    const index = all.findIndex((r) => r.id === id);
    if (index === -1) return { result: undefined };
    const next = [...all];
    next[index] = change(all[index]);
    return { rules: next, result: next[index] };
  });
}

export async function getRules(): Promise<CSSRule[]> {
  const all = await getAllRules();
  return all.filter((r) => !r.isArchived);
}

export async function getArchivedRules(): Promise<CSSRule[]> {
  const all = await getAllRules();
  return all.filter((r) => r.isArchived);
}

export async function getRulesByDomain(domain: string): Promise<CSSRule[]> {
  const rules = await getRules();
  return rules.filter((r) => domainMatches(domain, r.domain));
}

export async function getRuleById(id: string): Promise<CSSRule | undefined> {
  const all = await getAllRules();
  return all.find((r) => r.id === id);
}

export async function saveRule(
  rule: Omit<CSSRule, "id" | "createdAt" | "updatedAt" | "isArchived">
): Promise<CSSRule> {
  const now = Date.now();
  const newRule: CSSRule = {
    ...rule,
    id: generateId(),
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };
  return updateAllRules((all) => ({ rules: [...all, newRule], result: newRule }));
}

export async function updateRule(
  id: string,
  updates: Partial<Pick<CSSRule, "name" | "domain" | "css" | "enabled">>
): Promise<CSSRule | undefined> {
  return changeRule(id, (rule) => ({
    ...rule,
    ...updates,
    updatedAt: Date.now(),
  }));
}

export async function toggleRule(
  id: string,
  enabled: boolean
): Promise<CSSRule | undefined> {
  return updateRule(id, { enabled });
}

export function archivedRule(rule: CSSRule, now = Date.now()): CSSRule {
  return { ...rule, isArchived: true, updatedAt: now };
}

/** Restored rules come back turned off. */
export function restoredRule(rule: CSSRule, now = Date.now()): CSSRule {
  return { ...rule, isArchived: false, enabled: false, updatedAt: now };
}

export async function archiveRule(id: string): Promise<void> {
  await changeRule(id, (rule) => archivedRule(rule));
}

export async function restoreRule(id: string): Promise<void> {
  await changeRule(id, (rule) => restoredRule(rule));
}

export async function deleteRule(id: string): Promise<void> {
  await updateAllRules((all) => ({
    rules: all.filter((r) => r.id !== id),
    result: undefined,
  }));
}
