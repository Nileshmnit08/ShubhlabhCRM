/**
 * SL-COMPOSITION-OPENING-COSTING-02: costing arithmetic and rate suggestion (pure).
 *
 * Money is computed in whole paise with BigInt, rounding half up, which matches the database
 * (co_save_costing) exactly. Quantities always come from the saved opening record.
 */

export const COST_FIELDS = [
  { key: 'labour', column: 'labour_cost', label: 'Labour Cost' },
  { key: 'electricity', column: 'electricity_cost', label: 'Electricity Cost' },
  { key: 'processing', column: 'processing_cost', label: 'Processing Cost' },
  { key: 'packing', column: 'packing_cost', label: 'Packing Cost' },
  { key: 'other', column: 'other_cost', label: 'Other Expenses' },
];

// BigInt() calls, not 10n literals or **: the CRM build target is older than both for BigInt.
const big = (n) => BigInt(n);
const pow10 = (n) => BigInt('1' + '0'.repeat(n));

/** '35', '35.5' → scaled integer (BigInt); null when blank, negative or too precise. */
export function toScaled(value, decimals) {
  const text = String(value ?? '').trim();
  const match = /^(\d{1,12})(?:\.(\d*))?$/.exec(text);
  if (!match) return null;
  const fraction = match[2] || '';
  if (fraction.replace(/0+$/, '').length > decimals) return null;
  return BigInt(match[1]) * pow10(decimals) + BigInt(fraction.slice(0, decimals).padEnd(decimals, '0') || '0');
}

const divRound = (n, d) => (n + d / big(2)) / d;
const money = (paise) => Number(paise) / 100;

/**
 * lines: [{ id, quantityKg, rate }] where rate is the text typed (or a number); costs: { labour, … }.
 * Totals that depend on a missing or invalid rate are null, never a guess.
 */
export function computeCosting(lines, costs = {}) {
  let grams = big(0);
  let rawPaise = big(0);
  let missingRates = 0;
  const rows = (lines || []).map((line) => {
    const g = toScaled(line.quantityKg, 3) ?? big(0);
    grams += g;
    const rate = toScaled(line.rate, 4);
    if (rate === null) {
      missingRates += 1;
      return { id: line.id, amount: null, invalid: String(line.rate ?? '').trim() !== '' };
    }
    const paise = divRound(g * rate, big(100000)); // grams × (₹/kg ×10⁴) ÷ 10⁵ = paise
    rawPaise += paise;
    return { id: line.id, amount: money(paise), invalid: false };
  });

  let additionalPaise = big(0);
  const invalidCosts = [];
  for (const { key } of COST_FIELDS) {
    const text = String(costs[key] ?? '').trim();
    const paise = text === '' ? big(0) : toScaled(text, 2);
    if (paise === null) invalidCosts.push(key);
    else additionalPaise += paise;
  }

  const ready = missingRates === 0 && grams > big(0);
  const totalPaise = rawPaise + additionalPaise;
  const perKg = (paise) => money(divRound(paise * big(1000), grams));
  return {
    rows,
    missingRates,
    invalidCosts,
    totalKg: Number(grams) / 1000,
    rawMaterialCost: ready ? money(rawPaise) : null,
    rawCostPerKg: ready ? perKg(rawPaise) : null,
    additionalCost: invalidCosts.length ? null : money(additionalPaise),
    totalCost: ready && !invalidCosts.length ? money(totalPaise) : null,
    costPerKg: ready && !invalidCosts.length ? perKg(totalPaise) : null,
  };
}

const KG_PER_UNIT = { kg: 1, quintal: 100, mt: 1000 };

/**
 * Latest quote for a material dated on or before the production date, as ₹/kg. Quotes in units
 * without a fixed weight (e.g. Bag), rejected or deleted ones are not used. On the same date a
 * 'Purchase' price wins, then the most recently entered.
 */
export function suggestRate(entries, materialId, productionDate, { units = {}, priceTypes = {}, brokers = {} } = {}) {
  const candidates = [];
  for (const e of entries || []) {
    if (e.raw_material_id !== materialId || e.is_deleted || e.status === 'Rejected') continue;
    if (!e.entry_date || e.entry_date > productionDate) continue;
    const unit = units[e.unit_id] || e.unit;
    const kg = KG_PER_UNIT[String(unit || '').trim().toLowerCase()];
    if (!kg || !(Number(e.price) > 0)) continue;
    const type = priceTypes[e.price_type_id] || e.price_type || '';
    candidates.push({ e, kg, unit, type });
  }
  candidates.sort((a, b) => b.e.entry_date.localeCompare(a.e.entry_date)
    || Number(b.type === 'Purchase') - Number(a.type === 'Purchase')
    || String(b.e.created_at || '').localeCompare(String(a.e.created_at || '')));
  const best = candidates[0];
  if (!best) return null;
  const { e, kg, unit, type } = best;
  return {
    ratePerKg: Math.round((Number(e.price) / kg) * 10000) / 10000,
    effectiveDate: e.entry_date,
    priceEntryId: e.id,
    note: [brokers[e.broker_id], type, `₹${Number(e.price)} per ${unit}`, e.status && e.status !== 'Official' ? e.status : null]
      .filter(Boolean).join(' · ').slice(0, 200),
  };
}

/** The p_rates argument of co_save_costing. `rates` maps opening ingredient id → { value, suggestion }. */
export function buildRatePayload(ingredients, rates) {
  return ingredients.map((i) => {
    const { value, suggestion } = rates[i.id] || {};
    // A suggested rate that was then edited is a manual rate.
    const fromMaster = suggestion && toScaled(value, 4) !== null && toScaled(value, 4) === toScaled(suggestion.ratePerKg, 4);
    return {
      opening_ingredient_id: i.id,
      rate_per_kg: String(value).trim(),
      rate_source: fromMaster ? 'Price Master' : 'Manual',
      rate_effective_date: fromMaster ? suggestion.effectiveDate : null,
      rate_price_entry_id: fromMaster ? suggestion.priceEntryId : null,
      rate_source_note: fromMaster ? suggestion.note : null,
    };
  });
}

export const formatRupee = (value) => (value === null || value === undefined ? '—'
  : `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export const formatQty = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });

export const isNotInstalled = (error) => ['42P01', 'PGRST205', 'PGRST202', 'PGRST200'].includes(error?.code);

// ── Brand / type filters (proposal 270) ─────────────────────────────────────

/** Used until the type master is read, and by tests. */
export const GRADED_TYPES = [{ code: 'MOLASSES', has_grade: true }];

/**
 * Narrow a composition_openings query. Everything combines; brands and types are matched by id and
 * code. A grade is applied only when the chosen type has grades, and a record without a grade never
 * matches one.
 */
export function applyOpeningFilters(query, filters, meshTypes = GRADED_TYPES) {
  const { customerId, brandId, meshType, grade, dateFrom, dateTo, batch } = filters;
  let q = query;
  if (customerId) q = q.eq('customer_id', customerId);
  if (brandId) q = q.eq('brand_id', brandId);
  if (meshType) q = q.eq('mesh_type', meshType);
  if (grade && meshTypes.some((t) => t.code === meshType && t.has_grade)) q = q.eq('molasses_grade', grade);
  if (dateFrom) q = q.gte('production_date', dateFrom);
  if (dateTo) q = q.lte('production_date', dateTo);
  const text = String(batch || '').trim();
  if (text) q = q.ilike('batch_ref', `%${text.replace(/[\\%_]/g, '\\$&')}%`);
  return q;
}

/** Where costing stands for one opening with its composition_costings embedded. */
export function costingStatus(opening) {
  if (opening.status !== 'Submitted') return '—';
  const saved = opening.composition_costings || [];
  if (!saved.length) return 'Not costed';
  const latest = saved.reduce((a, b) => (b.revision_no > a.revision_no ? b : a));
  return latest.opening_revision === opening.revision ? `Costed (rev ${latest.revision_no})` : 'Needs re-costing';
}

// ── Costing formulation: management's copy of the opening (proposal 271) ────

/** bags × bag weight without float drift; '' while either is not usable. */
export function autoQuantity(bags, bagWeightKg) {
  const n = toScaled(bags, 0);
  const w = toScaled(bagWeightKg, 3);
  return n === null || w === null ? '' : String(Number(n * w) / 1000);
}

const same = (a, b, decimals) => toScaled(a, decimals) === toScaled(b, decimals);

/** 'Added' | 'Edited' | 'Original': how a line differs from what the supervisor opened. */
export function lineAdjustment(line) {
  const o = line.original;
  if (!o) return 'Added';
  return line.materialId === o.materialId && same(line.bags, o.bags, 0) && same(line.bagWeightKg, o.bagWeightKg, 3)
    && same(line.quantityKg, o.quantityKg, 3) ? 'Original' : 'Edited';
}

export const isManualQuantity = (line) => !same(line.quantityKg, autoQuantity(line.bags, line.bagWeightKg), 3);

/** Why a line cannot be used, or null. A blank rate is allowed until saving. */
export function lineError(line) {
  const bags = toScaled(line.bags, 0);
  const weight = toScaled(line.bagWeightKg, 3);
  const quantity = toScaled(line.quantityKg, 3);
  if (!line.materialId) return 'Choose a raw material from the list.';
  if (bags === null || bags < big(1) || bags > big(100000)) return 'Number of bags must be a whole number above 0.';
  if (weight === null || weight <= big(0) || weight > big(5000000)) return 'Bag weight must be above 0, up to 5000 kg (3 decimals).';
  if (quantity === null || quantity <= big(0) || quantity > big(100000000000)) return 'Total quantity must be above 0 (3 decimals).';
  if (String(line.rate ?? '').trim() !== '' && toScaled(line.rate, 4) === null) return 'Rate per kg must be 0 or more (4 decimals).';
  return null;
}

const asNumberText = (v) => String(Number(v));

/** A line of the supervisor's opening, as the starting point of a costing. */
export function openingLine(row) {
  const original = {
    materialId: row.raw_material_id, name: row.raw_material_name, bags: asNumberText(row.bags),
    bagWeightKg: asNumberText(row.bag_weight_kg), quantityKg: asNumberText(row.total_kg ?? row.quantity_kg),
  };
  return { key: row.id, openingIngredientId: row.id, ...original, rate: '', remarks: '', original };
}

/** A line of a saved revision (revisions made before 271 have no adjustment columns). */
export function savedLine(row) {
  const original = row.adjustment === 'Added' ? null : {
    materialId: row.original_material_id || row.raw_material_id,
    name: row.original_material_name || row.raw_material_name,
    bags: asNumberText(row.original_bags ?? row.bags),
    bagWeightKg: asNumberText(row.original_bag_weight_kg ?? row.bag_weight_kg),
    quantityKg: asNumberText(row.original_quantity_kg ?? row.quantity_kg),
  };
  return {
    key: row.line_key || row.opening_ingredient_id, openingIngredientId: row.opening_ingredient_id || null,
    materialId: row.raw_material_id, name: row.raw_material_name, bags: asNumberText(row.bags),
    bagWeightKg: asNumberText(row.bag_weight_kg), quantityKg: asNumberText(row.quantity_kg),
    rate: asNumberText(row.rate_per_kg), remarks: row.remarks || '', original, saved: row,
  };
}

const unchanged = (a, b) => a.materialId === b.materialId && same(a.bags, b.bags, 0)
  && same(a.bagWeightKg, b.bagWeightKg, 3) && same(a.quantityKg, b.quantityKg, 3);

/**
 * The working copy: the latest revision's adjustments applied to the opening as it is now. Where a
 * later correction changed an opening line, the corrected line wins and its name is reported.
 */
export function buildWorkingLines(openingRows, latest) {
  const saved = (latest?.composition_costing_ingredients || []).map(savedLine).sort((a, b) => a.saved.line_no - b.saved.line_no);
  const removedBefore = latest?.removed_lines || [];
  const lines = [];
  const removed = [];
  const notCarried = [];
  for (const row of openingRows) {
    const fresh = openingLine(row);
    const kept = saved.find((l) => l.openingIngredientId === row.id);
    const gone = removedBefore.find((r) => r.opening_ingredient_id === row.id);
    if (kept && unchanged(kept.original, fresh.original)) {
      lines.push(kept);
    } else if (gone && unchanged(openingLine({ ...gone, id: row.id }).original, fresh.original)) {
      removed.push(fresh);
    } else {
      if (kept && lineAdjustment(kept) === 'Edited') notCarried.push(fresh.name);
      if (gone) notCarried.push(fresh.name);
      // The rate survives a quantity correction, not a change of material.
      lines.push(kept && kept.materialId === fresh.materialId ? { ...fresh, rate: kept.rate, saved: kept.saved } : fresh);
    }
  }
  lines.push(...saved.filter((l) => !l.openingIngredientId));
  return { lines, removed, notCarried };
}

/** The p_lines argument of co_save_costing_lines. */
export function buildLinePayload(lines) {
  return lines.map((l) => {
    const { opening_ingredient_id: _unused, ...rate } = buildRatePayload([{ id: l.key }], { [l.key]: { value: l.rate, suggestion: l.suggestion } })[0];
    return {
      line_key: l.key, opening_ingredient_id: l.openingIngredientId, raw_material_id: l.materialId,
      bags: String(l.bags).trim(), bag_weight_kg: String(l.bagWeightKg).trim(), quantity_kg: String(l.quantityKg).trim(),
      remarks: String(l.remarks || '').trim() || null, ...rate,
    };
  });
}

/** True when materials or quantities differ from `basis` (the last revision, or the opening). */
export function needsReason(lines, basis) {
  if (lines.length !== basis.length) return true;
  return lines.some((l) => {
    const b = basis.find((x) => x.key === l.key);
    return !b || !unchanged(l, b);
  });
}
