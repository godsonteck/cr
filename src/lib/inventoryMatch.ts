export interface InventoryVariantSummary {
  id?: string;
  name: string;
  price?: number | string;
  stockCount?: number;
  inStock?: boolean;
  image?: string;
  options?: Record<string, string>;
}

export interface InventoryProductSummary {
  id: string;
  name: string;
  brand: string;
  category?: string;
  categoryLabel?: string;
  unit?: string;
  price?: number | string;
  stockCount?: number;
  inStock?: boolean;
  isPublished?: boolean;
  image?: string;
  images?: string[];
  variants?: InventoryVariantSummary[] | null;
}

export interface InventoryMatchCandidate {
  name: string;
  brand?: string;
  unit?: string;
  category?: string;
  variations?: Array<{ name: string; unit?: string }>;
}

export interface InventoryMatchResult {
  productId: string;
  name: string;
  brand: string;
  unit: string;
  price: number;
  stockCount: number;
  inStock: boolean;
  isPublished: boolean;
  image: string;
  existingVariantCount: number;
  matchType: 'exact' | 'existing-line' | 'similar';
  score: number;
  reason: string;
  matchedVariantNames: string[];
  newVariantNames: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'by', 'of', 'in', 'a', 'an', 'to', 'on',
]);

const SPELLING_EQUIVALENTS: Array<[RegExp, string]> = [
  [/\bmoisturising\b/g, 'moisturizing'],
  [/\bhydrating\b/g, 'hydrating'],
  [/\bcolour\b/g, 'color'],
  [/\bcolours\b/g, 'colors'],
  [/\bflavour\b/g, 'flavor'],
  [/\bflavours\b/g, 'flavors'],
  [/\brevitalising\b/g, 'revitalizing'],
  [/\bsulphate\b/g, 'sulfate'],
  [/\bsoothing\b/g, 'soothing'],
  [/\blitre\b/g, 'l'],
  [/\blitres\b/g, 'l'],
  [/\bliter\b/g, 'l'],
  [/\bliters\b/g, 'l'],
  [/\bgram\b/g, 'g'],
  [/\bgrams\b/g, 'g'],
];

export function normalizeInventoryText(value: string | null | undefined): string {
  let normalized = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d+)\s+(ml|l|g|kg|oz|pcs?|pack)\b/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  for (const [pattern, replacement] of SPELLING_EQUIVALENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized.replace(/\s+/g, ' ').trim();
}

function normalizeBrandKey(brand: string | null | undefined): string {
  const normalized = normalizeInventoryText(brand).replace(/\s+/g, '');
  if (!normalized || normalized === 'unbranded' || normalized === 'generic') return '';
  return normalized;
}

function stripBrandFromName(normalizedName: string, normalizedBrand: string): string {
  if (!normalizedBrand) return normalizedName;
  const brandWords = normalizedBrand.split(' ').filter(Boolean);
  if (!brandWords.length) return normalizedName;
  const nameWords = normalizedName.split(' ').filter(Boolean);
  const filtered = nameWords.filter(word => !brandWords.includes(word));
  return filtered.length ? filtered.join(' ') : normalizedName;
}

function tokenizeCore(normalizedText: string): Set<string> {
  return new Set(
    normalizedText
      .split(' ')
      .map(t => t.trim())
      .filter(t => t.length > 0 && !STOP_WORDS.has(t)),
  );
}

function brandsAreCompatible(
  candBrandRaw: string | undefined,
  itemBrandRaw: string | undefined,
  candNameNorm: string,
  itemNameNorm: string,
): { sameBrand: boolean; conflict: boolean } {
  const candBrandKey = normalizeBrandKey(candBrandRaw);
  const itemBrandKey = normalizeBrandKey(itemBrandRaw);
  const candBrandNorm = normalizeInventoryText(candBrandRaw);
  const itemBrandNorm = normalizeInventoryText(itemBrandRaw);

  if (candBrandKey && itemBrandKey) {
    if (candBrandKey === itemBrandKey) return { sameBrand: true, conflict: false };
    if (candBrandKey.includes(itemBrandKey) || itemBrandKey.includes(candBrandKey)) {
      return { sameBrand: true, conflict: false };
    }
    return { sameBrand: false, conflict: true };
  }

  if (candBrandNorm && itemNameNorm.includes(candBrandNorm)) {
    return { sameBrand: true, conflict: false };
  }
  if (itemBrandNorm && candNameNorm.includes(itemBrandNorm)) {
    return { sameBrand: true, conflict: false };
  }

  return { sameBrand: false, conflict: false };
}

export function findInventoryMatches(
  candidate: InventoryMatchCandidate,
  inventory: InventoryProductSummary[],
  options: { excludeProductId?: string; limit?: number } = {},
): InventoryMatchResult[] {
  const candNameNorm = normalizeInventoryText(candidate.name);
  if (!candNameNorm) return [];

  const candBrandNorm = normalizeInventoryText(candidate.brand);
  const candCore = stripBrandFromName(candNameNorm, candBrandNorm);
  const candCoreTokens = tokenizeCore(candCore);
  const candUnitNorm = normalizeInventoryText(candidate.unit);
  const limit = Math.max(1, options.limit ?? 3);

  const results: InventoryMatchResult[] = [];

  for (const item of inventory) {
    if (options.excludeProductId && item.id === options.excludeProductId) continue;

    const itemNameNorm = normalizeInventoryText(item.name);
    if (!itemNameNorm) continue;

    const itemBrandNorm = normalizeInventoryText(item.brand);
    const itemCore = stripBrandFromName(itemNameNorm, itemBrandNorm);
    const itemCoreTokens = tokenizeCore(itemCore);

    const { sameBrand, conflict } = brandsAreCompatible(
      candidate.brand,
      item.brand,
      candNameNorm,
      itemNameNorm,
    );

    if (conflict && candNameNorm !== itemNameNorm) {
      continue;
    }

    let score = 0;
    let exactMatch = false;

    if (candNameNorm === itemNameNorm || (candCore && candCore === itemCore && (sameBrand || !candBrandNorm || !itemBrandNorm))) {
      score = sameBrand ? 0.98 : 0.9;
      exactMatch = true;
    } else if (candCoreTokens.size > 0 && itemCoreTokens.size > 0) {
      let overlap = 0;
      for (const token of candCoreTokens) {
        if (itemCoreTokens.has(token)) overlap++;
      }
      if (overlap === 0) continue;

      const union = new Set([...candCoreTokens, ...itemCoreTokens]).size;
      const jaccard = overlap / union;
      const containment = overlap / Math.min(candCoreTokens.size, itemCoreTokens.size);

      // Guard against single generic-token collisions (e.g. "Cream" vs "Eye Cream").
      const minCoreSize = Math.min(candCoreTokens.size, itemCoreTokens.size);
      if (overlap === 1 && minCoreSize > 1 && jaccard < 0.45) {
        continue;
      }

      if (sameBrand) {
        score = Math.min(0.95, 0.28 + 0.52 * jaccard + 0.18 * containment);
      } else {
        score = Math.min(0.9, 0.65 * jaccard + 0.35 * containment);
      }

      const itemUnitNorm = normalizeInventoryText(item.unit);
      if (candUnitNorm && itemUnitNorm && candUnitNorm === itemUnitNorm) {
        score = Math.min(0.97, score + 0.04);
      }
    }

    if (score < 0.62) continue;

    const existingVariants = Array.isArray(item.variants) ? item.variants : [];
    const existingVariantNorms = existingVariants.map(v => normalizeInventoryText(v.name));
    const candidateVariantNames = (candidate.variations || []).map(v => v.name.trim()).filter(Boolean);

    const matchedVariantNames: string[] = [];
    const newVariantNames: string[] = [];

    for (const vName of candidateVariantNames) {
      const vNorm = normalizeInventoryText(vName);
      const isExisting = existingVariantNorms.some(
        existing => existing === vNorm || (vNorm.length >= 3 && (existing.includes(vNorm) || vNorm.includes(existing))),
      );
      if (isExisting) matchedVariantNames.push(vName);
      else newVariantNames.push(vName);
    }

    let matchType: InventoryMatchResult['matchType'] = exactMatch || score >= 0.86 ? 'exact' : 'similar';
    let reason = exactMatch
      ? 'Exact product name and brand match in inventory'
      : sameBrand
        ? `Same brand (${item.brand}) and ${Math.round(score * 100)}% name match`
        : `${Math.round(score * 100)}% product name match in inventory`;

    if (candidateVariantNames.length > 0 && (existingVariants.length > 0 || newVariantNames.length > 0)) {
      if (newVariantNames.length > 0) {
        matchType = 'existing-line';
        reason = existingVariants.length > 0
          ? `Product line exists (${existingVariants.length} variation${existingVariants.length === 1 ? '' : 's'}) — ${newVariantNames.length} new variation${newVariantNames.length === 1 ? '' : 's'} detected`
          : `Product exists as a single listing — ${newVariantNames.length} variation${newVariantNames.length === 1 ? '' : 's'} can be merged`;
      } else if (matchedVariantNames.length > 0) {
        matchType = 'exact';
        reason = `Matching product and variation${matchedVariantNames.length === 1 ? '' : 's'} already in inventory`;
      }
    }

    results.push({
      productId: item.id,
      name: item.name,
      brand: item.brand,
      unit: item.unit || '',
      price: Number(item.price || 0),
      stockCount: Number(item.stockCount ?? 0),
      inStock: Boolean(item.inStock),
      isPublished: item.isPublished !== false,
      image: item.image || item.images?.[0] || '',
      existingVariantCount: existingVariants.length,
      matchType,
      score: Number(score.toFixed(3)),
      reason,
      matchedVariantNames,
      newVariantNames,
    });
  }

  return results
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}
