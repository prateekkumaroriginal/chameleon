import type { Palette, PaletteVariant } from "@/types/palette";
import { PALETTES_STORAGE_KEY } from "@/config";
import { domainMatches } from "@/lib/domain";
import { generateId } from "@/lib/id";

export async function getAllPalettes(): Promise<Palette[]> {
  const result = await chrome.storage.local.get(PALETTES_STORAGE_KEY);
  return (result[PALETTES_STORAGE_KEY] as Palette[] | undefined) ?? [];
}

/** Writes the whole list. Only call while holding the palettes lock. */
export async function writeAllPalettes(palettes: Palette[]): Promise<void> {
  await chrome.storage.local.set({ [PALETTES_STORAGE_KEY]: palettes });
}

export type PalettesUpdate<T> = { palettes?: Palette[]; result: T };

/**
 * Reads, changes and writes the palettes inside a lock shared by every extension page and the
 * service worker, so an agent's write and a UI save can't overwrite each other.
 * Return no `palettes` to skip the write. A thrown error saves nothing.
 */
export async function updateAllPalettes<T>(
  update: (palettes: Palette[]) => PalettesUpdate<T>
): Promise<T> {
  return await navigator.locks.request(PALETTES_STORAGE_KEY, async () => {
    const next = update(await getAllPalettes());
    if (next.palettes) await writeAllPalettes(next.palettes);
    return next.result;
  });
}

function changePalette(
  id: string,
  change: (palette: Palette) => Palette
): Promise<Palette | undefined> {
  return updateAllPalettes((all) => {
    const index = all.findIndex((p) => p.id === id);
    if (index === -1) return { result: undefined };
    const next = [...all];
    next[index] = change(all[index]);
    return { palettes: next, result: next[index] };
  });
}

export async function getPalettes(): Promise<Palette[]> {
  const all = await getAllPalettes();
  return all.filter((p) => !p.isArchived);
}

export async function getArchivedPalettes(): Promise<Palette[]> {
  const all = await getAllPalettes();
  return all.filter((p) => p.isArchived);
}

export async function getPalettesByDomain(domain: string): Promise<Palette[]> {
  const palettes = await getPalettes();
  return palettes.filter((p) => domainMatches(domain, p.domain));
}

export async function getPaletteById(id: string): Promise<Palette | undefined> {
  const all = await getAllPalettes();
  return all.find((p) => p.id === id);
}

export async function savePalette(
  data: Omit<Palette, "id" | "createdAt" | "updatedAt" | "isArchived">
): Promise<Palette> {
  const now = Date.now();
  const newPalette: Palette = {
    ...data,
    id: generateId(),
    variants: data.variants.map((v) => ({
      ...v,
      id: v.id || generateId(),
    })),
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };
  return updateAllPalettes((all) => ({
    palettes: [...all, newPalette],
    result: newPalette,
  }));
}

export async function updatePalette(
  id: string,
  updates: Partial<Pick<Palette, "name" | "domain" | "enabled" | "activeVariantId" | "variants">>
): Promise<Palette | undefined> {
  // If variants are being updated, ensure each has an ID
  const changes = updates.variants
    ? {
        ...updates,
        variants: updates.variants.map((v) => ({
          ...v,
          id: v.id || generateId(),
        })),
      }
    : updates;

  return changePalette(id, (palette) => ({
    ...palette,
    ...changes,
    updatedAt: Date.now(),
  }));
}

export async function setActiveVariant(
  id: string,
  variantId: string
): Promise<Palette | undefined> {
  return updatePalette(id, { activeVariantId: variantId });
}

export async function togglePalette(
  id: string,
  enabled: boolean
): Promise<Palette | undefined> {
  return updatePalette(id, { enabled });
}

export function archivedPalette(palette: Palette, now = Date.now()): Palette {
  return { ...palette, isArchived: true, enabled: false, updatedAt: now };
}

/** Restored palettes come back turned off. */
export function restoredPalette(palette: Palette, now = Date.now()): Palette {
  return { ...palette, isArchived: false, enabled: false, updatedAt: now };
}

export async function archivePalette(id: string): Promise<void> {
  await changePalette(id, (palette) => archivedPalette(palette));
}

export async function restorePalette(id: string): Promise<void> {
  await changePalette(id, (palette) => restoredPalette(palette));
}

export async function deletePalette(id: string): Promise<void> {
  await updateAllPalettes((all) => ({
    palettes: all.filter((p) => p.id !== id),
    result: undefined,
  }));
}

/** Helper to create empty variant stubs for new palettes */
export function createEmptyVariant(name: string = ""): PaletteVariant {
  return {
    id: generateId(),
    name,
    css: "",
  };
}
