/**
 * CRM-CUSTOMER-PRICE-BULK-ENTRY-01
 * Pure calculation, validation, summary, and publish-mapping helpers for
 * structured material-wise packing + total price -> per-kg rate entry.
 */

export const EXAMPLE_BULK_PRICE_ROWS = [
  { id: 'ex-1', materialName: 'खल', packingKg: '49', totalPrice: '2350' },
  { id: 'ex-2', materialName: 'बिनौला', packingKg: '49', totalPrice: '2700' },
  { id: 'ex-3', materialName: 'चूरी मिक्सचर', packingKg: '40', totalPrice: '1450' },
  { id: 'ex-4', materialName: 'चना चूरी', packingKg: '40', totalPrice: '1780' },
  { id: 'ex-5', materialName: 'चना छिलका', packingKg: '19', totalPrice: '730' },
  { id: 'ex-6', materialName: 'चना खंडा', packingKg: '40', totalPrice: '1900' },
  { id: 'ex-7', materialName: 'चना', packingKg: '100', totalPrice: '9000' },
  { id: 'ex-8', materialName: 'मेथी', packingKg: '100', totalPrice: '9300' },
  { id: 'ex-9', materialName: 'सोयाबीन', packingKg: '100', totalPrice: '9000' },
  { id: 'ex-10', materialName: 'मक्का', packingKg: '100', totalPrice: '3500' },
];

/**
 * Calculates per-kg rate = totalPrice / packingKg.
 * Rejects zero/negative packing and negative total price.
 */
export function calculatePerKgRate(totalPrice, packingKg) {
  const total = Number(totalPrice);
  const packing = Number(packingKg);

  if (packingKg === '' || packingKg === null || packingKg === undefined || Number.isNaN(packing)) {
    return { exactRate: null, roundedRate: null, isValid: false, error: 'Packing weight (kg) is required' };
  }
  if (packing <= 0) {
    return { exactRate: null, roundedRate: null, isValid: false, error: 'Packing weight must be greater than 0 kg' };
  }
  if (totalPrice === '' || totalPrice === null || totalPrice === undefined || Number.isNaN(total)) {
    return { exactRate: null, roundedRate: null, isValid: false, error: 'Total price (₹) is required' };
  }
  if (total < 0) {
    return { exactRate: null, roundedRate: null, isValid: false, error: 'Total price cannot be negative' };
  }

  const exactRate = total / packing;
  const roundedRate = Math.round(exactRate * 100) / 100;
  return { exactRate, roundedRate, isValid: true, error: null };
}

/**
 * Validates all rows for required fields, positive packing, non-negative price, and duplicates.
 */
export function validateBulkRows(rows = []) {
  const rowErrors = new Map();
  const seenNames = new Map();
  const seenMaterialIds = new Map();

  for (const row of rows || []) {
    const errs = [];
    const name = String(row.materialName || '').trim();
    if (!name) {
      errs.push('Material name is required');
    } else {
      const key = name.toLowerCase();
      if (seenNames.has(key)) {
        errs.push(`Duplicate material "${name}"`);
      } else {
        seenNames.set(key, row.id);
      }
    }

    if (row.rawMaterialId) {
      if (seenMaterialIds.has(row.rawMaterialId)) {
        errs.push('Duplicate linked material');
      } else {
        seenMaterialIds.set(row.rawMaterialId, row.id);
      }
    }

    const calc = calculatePerKgRate(row.totalPrice, row.packingKg);
    if (!calc.isValid && calc.error) {
      errs.push(calc.error);
    }

    if (errs.length > 0) {
      rowErrors.set(row.id, errs.join('; '));
    }
  }

  return {
    isValid: rowErrors.size === 0 && (rows || []).length > 0,
    rowErrors,
  };
}

/**
 * Computes summary metrics above the bulk table.
 */
export function computeBulkSummary(rows = []) {
  const totalMaterials = (rows || []).length;
  let totalPriceEntries = 0;
  let rateSum = 0;

  for (const row of rows || []) {
    const calc = calculatePerKgRate(row.totalPrice, row.packingKg);
    if (calc.isValid && Number(row.totalPrice) > 0) {
      totalPriceEntries += 1;
      rateSum += calc.roundedRate;
    }
  }

  const avgPerKgRate = totalPriceEntries > 0
    ? Math.round((rateSum / totalPriceEntries) * 100) / 100
    : null;

  return {
    totalMaterials,
    totalPriceEntries,
    avgPerKgRate,
  };
}

/**
 * Matches a bulk row to a raw_materials master record by explicit rawMaterialId,
 * Hindi name, or English name.
 */
export function matchRawMaterial(row, allMaterials = []) {
  if (row.rawMaterialId) {
    const byId = allMaterials.find((m) => m.id === row.rawMaterialId);
    if (byId) return byId;
  }
  const q = String(row.materialName || '').trim().toLowerCase();
  if (!q) return null;
  return (
    allMaterials.find(
      (m) =>
        (m.name_hi && m.name_hi.trim().toLowerCase() === q) ||
        (m.name_en && m.name_en.trim().toLowerCase() === q)
    ) || null
  );
}

/**
 * Maps validated bulk rows into pendingPublishItems compatible with CustomerPricePublishing's
 * existing confirmation modal & executeSave(true, publishItems) workflow.
 */
export function buildBulkPublishItems({ rows = [], allMaterials = [], latestPrices = {}, effectiveDate }) {
  const publishItems = [];
  const unmappedNames = [];

  for (const row of rows || []) {
    const calc = calculatePerKgRate(row.totalPrice, row.packingKg);
    if (!calc.isValid) continue;

    const matched = matchRawMaterial(row, allMaterials);
    if (!matched) {
      unmappedNames.push(row.materialName || 'Unnamed');
      continue;
    }

    const lp = latestPrices[matched.id] || null;
    const currentPrice = lp ? Number(lp.price) : null;
    const currentUnit = lp ? lp.unit : null;

    let delta = null;
    if (lp) {
      if (currentUnit && currentUnit !== 'Kg') {
        delta = { unitMismatch: true };
      } else {
        const diff = calc.roundedRate - currentPrice;
        const percent = currentPrice > 0 ? (diff / currentPrice) * 100 : 0;
        delta = {
          diff,
          percent,
          isIncrease: diff > 0,
          isDecrease: diff < 0,
          isUnchanged: diff === 0,
        };
      }
    }

    publishItems.push({
      materialId: matched.id,
      name_en: matched.name_en || row.materialName,
      name_hi: matched.name_hi || row.materialName,
      newPrice: calc.roundedRate,
      unit: 'Kg',
      effective_date: effectiveDate,
      remarks: `Packing: ${Number(row.packingKg)} kg | Total: ₹${Number(row.totalPrice)}`,
      currentPrice,
      currentUnit,
      draftId: null,
      delta,
    });
  }

  return { publishItems, unmappedNames };
}
