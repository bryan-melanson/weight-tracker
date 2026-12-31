/* On-demand search of USDA FoodData Central's Branded Foods catalog. The
   bundled food index stays available offline; branded search uses the USDA
   API only when someone explicitly asks for it. */

export const BRANDED_API_KEY_STORAGE = 'weight-tracker.usda-api-key';
const SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';

function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadBrandedApiKey(storage = browserStorage()) {
  try {
    return storage?.getItem(BRANDED_API_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveBrandedApiKey(value, storage = browserStorage()) {
  try {
    if (!storage) return false;
    const key = String(value || '').trim();
    if (key) storage.setItem(BRANDED_API_KEY_STORAGE, key);
    else storage.removeItem(BRANDED_API_KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}

/* Branded search results report energy per 100 g. Include the label serving
   as a weighed portion when USDA supplies its gram weight. */
export function foodFromBranded(result) {
  const nutrients = result.foodNutrients || [];
  const nutrient = nutrients.find((item) => Number(item.nutrientId ?? item.nutrient?.id) === 1008)
    || nutrients.find((item) =>
      String(item.nutrientNumber ?? item.nutrient?.number) === '208'
      && String(item.unitName ?? item.nutrient?.unitName ?? '').toUpperCase() === 'KCAL',
    )
    || nutrients.find((item) =>
      /energy/i.test(item.nutrientName ?? item.nutrient?.name ?? '')
      && String(item.unitName ?? item.nutrient?.unitName ?? '').toUpperCase() === 'KCAL',
    );
  const kcal100 = Number(nutrient?.value ?? nutrient?.amount);
  if (!Number.isFinite(kcal100) || kcal100 < 0) return null;

  const description = String(result.description || '').trim();
  if (!description) return null;
  const brand = String(result.brandName || result.brandOwner || '').trim();
  const name = (
    brand && !description.toLocaleLowerCase().includes(brand.toLocaleLowerCase())
      ? `${description} — ${brand}`
      : description
  ).slice(0, 160);

  const food = {
    name,
    kcal100,
    portions: [],
    brandOwner: String(result.brandOwner || '').trim(),
    fdcId: result.fdcId ?? null,
  };
  const size = Number(result.servingSize);
  const unit = String(result.servingSizeUnit || '').trim().toLowerCase();
  const grams = unit === 'mg' ? size / 1000
    : ['oz', 'onz', 'ounce', 'ounces'].includes(unit) ? size * 28.3495
      : size;
  if (size > 0 && ['g', 'gr', 'grm', 'gram', 'grams', 'mg', 'oz', 'onz', 'ounce', 'ounces'].includes(unit) && grams > 0) {
    const label = String(result.householdServingFullText || `serving (${grams} g)`)
      .trim()
      .replace(/^1\s+/i, '');
    food.portions.push({ label: label || 'serving', grams });
  }
  return food;
}

export async function searchBrandedFoods(query, apiKey, {
  fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  const params = new URLSearchParams({
    query: String(query || '').trim(),
    dataType: 'Branded',
    pageSize: '10',
    pageNumber: '1',
    api_key: String(apiKey || '').trim(),
  });
  const response = await fetchImpl(`${SEARCH_URL}?${params}`, { signal });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('USDA did not accept this API key. Check it and try again.');
    }
    if (response.status === 429) {
      throw new Error('USDA search is rate-limited right now. Try again later.');
    }
    throw new Error(`USDA branded search failed (${response.status}).`);
  }
  const data = await response.json();
  return (Array.isArray(data.foods) ? data.foods : [])
    .map(foodFromBranded)
    .filter(Boolean);
}
