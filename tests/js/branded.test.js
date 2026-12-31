import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BRANDED_API_KEY_STORAGE,
  foodFromBranded,
  loadBrandedApiKey,
  saveBrandedApiKey,
  searchBrandedFoods,
} from '../../static/js/foods/branded.js';

const popTart = {
  fdcId: 2649690,
  description: "Kellogg's Pop-Tarts Blueberry",
  brandName: "Kellogg's Pop-Tarts",
  brandOwner: 'Kellogg Company US',
  servingSize: 48,
  servingSizeUnit: 'GRM',
  householdServingFullText: '1 Pastry',
  foodNutrients: [{ nutrientId: 1008, nutrientName: 'Energy', unitName: 'KCAL', value: 354 }],
};

describe('USDA branded foods', () => {
  it('converts an API result to a food with its serving and per-100 g energy', () => {
    assert.deepEqual(foodFromBranded(popTart), {
      name: "Kellogg's Pop-Tarts Blueberry",
      kcal100: 354,
      portions: [{ label: 'Pastry', grams: 48 }],
      brandOwner: 'Kellogg Company US',
      fdcId: 2649690,
    });
  });

  it('includes the brand when the description omits it', () => {
    const food = foodFromBranded({
      ...popTart,
      description: 'Blueberry toaster pastry',
    });
    assert.equal(food.name, 'Blueberry toaster pastry — Kellogg\'s Pop-Tarts');
  });

  it('ignores foods without a name or energy value', () => {
    assert.equal(foodFromBranded({ ...popTart, foodNutrients: [] }), null);
    assert.equal(foodFromBranded({ ...popTart, description: '' }), null);
  });

  it('uses kcal rather than a kilojoule energy value', () => {
    const food = foodFromBranded({
      ...popTart,
      foodNutrients: [
        { nutrientId: 1062, nutrientName: 'Energy', unitName: 'KJ', value: 1481 },
        { nutrientId: 1008, nutrientName: 'Energy', unitName: 'KCAL', value: 354 },
      ],
    });
    assert.equal(food.kcal100, 354);
  });

  it('requests only USDA Branded results and maps the response', async () => {
    let request;
    const foods = await searchBrandedFoods('pop tart', 'my-key', {
      fetchImpl: async (url, options) => {
        request = { url: new URL(url), options };
        return { ok: true, json: async () => ({ foods: [popTart] }) };
      },
    });
    assert.equal(request.url.origin, 'https://api.nal.usda.gov');
    assert.equal(request.url.pathname, '/fdc/v1/foods/search');
    assert.equal(request.url.searchParams.get('query'), 'pop tart');
    assert.equal(request.url.searchParams.get('dataType'), 'Branded');
    assert.equal(request.url.searchParams.get('api_key'), 'my-key');
    assert.equal(request.url.searchParams.get('pageSize'), '10');
    assert.equal(foods[0].name, popTart.description);
  });

  it('explains an invalid key and a rate limit without exposing the key', async () => {
    for (const [status, message] of [
      [403, /did not accept this API key/],
      [429, /rate-limited/],
    ]) {
      await assert.rejects(
        searchBrandedFoods('pop tart', 'secret-key', {
          fetchImpl: async () => ({ ok: false, status }),
        }),
        (error) => {
          assert.match(error.message, message);
          assert.doesNotMatch(error.message, /secret-key/);
          return true;
        },
      );
    }
  });
});

describe('branded API key storage', () => {
  const memoryStorage = () => {
    const values = new Map();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key),
    };
  };

  it('stores, reads, and removes a trimmed key', () => {
    const storage = memoryStorage();
    assert.equal(saveBrandedApiKey('  key-value  ', storage), true);
    assert.equal(loadBrandedApiKey(storage), 'key-value');
    assert.equal(saveBrandedApiKey('', storage), true);
    assert.equal(storage.getItem(BRANDED_API_KEY_STORAGE), null);
  });

  it('handles browser storage errors without throwing', () => {
    const storage = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('blocked'); },
      removeItem() { throw new Error('blocked'); },
    };
    assert.equal(loadBrandedApiKey(storage), '');
    assert.equal(saveBrandedApiKey('key', storage), false);
  });
});
