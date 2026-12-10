/** Print / PDF layout of one costing (SL-COMPOSITION-OPENING-COSTING-02). */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { COST_FIELDS, formatQty } from './compositionCosting';

// The built-in PDF font has no rupee glyph.
const rs = (v) => (v === null || v === undefined ? '-' : `Rs. ${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export function buildCostingPdf(report) {
  const doc = new jsPDF();
  doc.setFontSize(15);
  doc.text('Shubh Labh - Composition Costing', 14, 16);
  doc.setFontSize(10);
  doc.text(report.savedLabel, 14, 23);
  autoTable(doc, {
    startY: 27,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1 },
    body: [
      ['Customer', report.customerName, 'Production date', report.productionDate],
      ['Batch', report.batchRef, 'Supervisor', report.supervisorName],
      ['Brand', report.brandName || '-', 'Mesh / type', report.meshTypeName || '-'],
      ...(report.grade ? [['Molasses grade', report.grade, '', '']] : []),
      ['Ingredients / bags', `${report.lines.length} / ${report.totalBags}`, 'Total quantity', `${formatQty(report.totals.totalKg)} kg`],
    ],
  });
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 4,
    head: [['Raw Material', 'Bags', 'Bag Wt (kg)', 'Quantity (kg)', 'Rate/kg', 'Amount']],
    body: report.lines.map((l) => [l.name, l.bags, formatQty(l.bagWeightKg), formatQty(l.quantityKg),
      l.rate === '' ? '-' : l.rate, rs(l.amount)]),
    foot: [['Total', report.totalBags, '', formatQty(report.totals.totalKg), '', rs(report.totals.rawMaterialCost)]],
    styles: { fontSize: 9 },
  });
  if (report.removed?.length) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 2,
      theme: 'plain',
      styles: { fontSize: 8, cellPadding: 1 },
      body: [[`Removed from the supervisor's opening: ${report.removed.join(', ')}`]],
    });
  }
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 6,
    theme: 'grid',
    styles: { fontSize: 9 },
    columnStyles: { 1: { halign: 'right' } },
    body: [
      ['Raw material cost', rs(report.totals.rawMaterialCost)],
      ['Raw material cost per kg', rs(report.totals.rawCostPerKg)],
      ...COST_FIELDS.map((f) => [f.label, rs(Number(report.costs[f.key] || 0))]),
      ['Total additional costs', rs(report.totals.additionalCost)],
      ['Total manufacturing cost', rs(report.totals.totalCost)],
      ['Final manufacturing cost per kg', rs(report.totals.costPerKg)],
    ],
  });
  return doc;
}
