// Composition Material Opening — pure calculation and validation (SL-COMPOSITION-OPENING-COSTING-02).
// Weights are summed as whole grams so decimal bag weights never drift.

export const MAX_BAG_WEIGHT_KG = 5000;
export const MAX_BAGS = 100000;

/** Number typed by a supervisor ('50', '25.5', '25,5' is rejected), else NaN. */
export function parseQuantity(value) {
  const text = String(value ?? '').trim();
  return /^\d+(\.\d{1,3})?$/.test(text) ? Number(text) : NaN;
}

/** Error text for one ingredient's inputs, or null. */
export function ingredientError({ rawMaterialId, bagWeightKg, bags }) {
  if (!rawMaterialId) return 'कच्चा माल चुनें (Select a raw material).';
  const weight = parseQuantity(bagWeightKg);
  if (!(weight > 0) || weight > MAX_BAG_WEIGHT_KG) return 'बोरी का वजन 0 से अधिक रखें, अधिकतम 3 दशमलव (Bag weight must be above 0).';
  const count = parseQuantity(bags);
  if (!Number.isInteger(count) || count <= 0 || count > MAX_BAGS) return 'बोरियों की संख्या पूरी संख्या होनी चाहिए (Number of bags must be a whole number above 0).';
  return null;
}

const grams = (ing) => {
  const w = Number(ing.bagWeightKg);
  const n = Number(ing.bags);
  return Number.isFinite(w) && Number.isFinite(n) && w > 0 && n > 0 ? Math.round(w * 1000) * n : 0;
};

/** Total weight of one ingredient = bag weight × number of bags. */
export const ingredientKg = (ing) => grams(ing) / 1000;

/** Summary totals. Bags and kg count only what is marked Opened. */
export function openingTotals(ingredients) {
  const list = ingredients || [];
  const opened = list.filter((i) => i.openingStatus === 'Opened');
  return {
    count: list.length,
    pending: list.length - opened.length,
    bags: opened.reduce((sum, i) => sum + Number(i.bags || 0), 0),
    kg: opened.reduce((sum, i) => sum + grams(i), 0) / 1000,
  };
}

export const formatKg = (kg) => Number(kg || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });

// ── Classification (proposal 270) ───────────────────────────────────────────

/** Built-in values, used until the master list has been downloaded. Codes match the database. */
export const DEFAULT_MESH_TYPES = [
  {
    code: 'MOLASSES', name: 'Molasses', name_hi: 'शीरा', has_grade: true,
    grades: [{ code: 'LOW', name: 'Low', name_hi: 'कम' }, { code: 'MEDIUM', name: 'Medium', name_hi: 'मध्यम' }, { code: 'HIGH', name: 'High', name_hi: 'ज़्यादा' }],
  },
  { code: 'DRY_POWDER_MESH', name: 'Dry Powder Mesh', name_hi: 'सूखा पाउडर मेश', has_grade: false, grades: [] },
  { code: 'PELLET_MESH', name: 'Pellet-Based Mesh', name_hi: 'पेलेट मेश', has_grade: false, grades: [] },
];

/** Choosing a type: a grade survives only for a graded type that offers it. */
export function pickMeshType(record, type) {
  const keeps = type.has_grade && (type.grades || []).some((g) => g.code === record.molassesGrade);
  return { meshType: type.code, meshTypeName: type.name, molassesGrade: keeps ? record.molassesGrade : null };
}

/** Why the brand / type / grade are not complete, or null. */
export function classificationError({ brandId, meshType, molassesGrade }, meshTypes = DEFAULT_MESH_TYPES) {
  if (!brandId) return 'ब्रांड चुनें (Select the brand).';
  if (!meshType) return 'मेश / प्रोडक्ट टाइप चुनें (Select the mesh / product type).';
  if (meshTypes.find((t) => t.code === meshType)?.has_grade && !molassesGrade) return 'शीरा ग्रेड चुनें (Select the Molasses grade).';
  return null;
}

/** Error text for the header fields, or null. */
export function headerError({ customerId, productionDate, batchRef }) {
  if (!customerId) return 'पार्टी / ग्राहक चुनें (Select the party).';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(productionDate || '')) return 'प्रोडक्शन तारीख चुनें (Select the production date).';
  const batch = String(batchRef || '').trim();
  if (!batch || batch.length > 60) return 'बैच / रेफरेंस नंबर भरें (Enter the batch number).';
  return null;
}

/**
 * Why this record cannot be submitted yet, or null. classify: false for an admin correcting a
 * record from before brands were recorded.
 */
export function submitError(record, { meshTypes, classify = true } = {}) {
  const header = headerError(record) || (classify ? classificationError(record, meshTypes) : null);
  if (header) return header;
  const list = record.ingredients || [];
  if (!list.length) return 'कम से कम एक माल जोड़ें (Add at least one ingredient).';
  const bad = list.map(ingredientError).find(Boolean);
  if (bad) return bad;
  if (list.some((i) => i.openingStatus !== 'Opened')) return 'कुछ माल अभी Pending है — खोलने के बाद Opened करें (Some ingredients are still Pending).';
  return null;
}

/** Rows whose name or code contains every typed word. */
export function searchMasters(rows, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows || [];
  return (rows || []).filter((r) => {
    const hay = `${r.name || ''} ${r.name_hi || ''} ${r.code || ''} ${r.city || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
