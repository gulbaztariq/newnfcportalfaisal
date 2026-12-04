/* PDF invoices / plan sheets and CSV / XLSX / PDF exports */
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const dayjs = require('dayjs');
const settings = require('./settings');

const money = (v, cur = '$') => `${cur}${Number(v || 0).toFixed(2)}`;

function pdfToBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function header(doc, s, title, sub) {
  doc.rect(0, 0, doc.page.width, 110).fill('#6d5dfc');
  doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text(s.app_name || 'NFC Profile', 48, 36);
  doc.fontSize(10).font('Helvetica').text([s.email, s.phone && `+${s.region_code} ${s.phone}`, s.address].filter(Boolean).join('  ·  '), 48, 66, { width: 330 });
  doc.fontSize(20).font('Helvetica-Bold').text(title, 360, 36, { width: 190, align: 'right' });
  if (sub) doc.fontSize(10).font('Helvetica').text(sub, 360, 66, { width: 190, align: 'right' });
  doc.fillColor('#27273a').moveDown(4);
}

/**
 * invoice({ number, date, status, billTo:{name,email,address}, items:[{description,qty,price}], subtotal, discount, taxName, taxAmount, total, currency, method })
 */
const fs = require('fs');
const path = require('path');
const { uploadDir } = require('../config');
const hexOr = (c, d) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : d);
const latin = (x) => /^[\x20-\xff]*$/.test(x); // the built-in PDF fonts cannot draw symbols like the rupee sign: use the currency code instead
const cash = (v) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plain = (html) => String(html || '').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
/** the logo as PNG/JPEG bytes when it was uploaded as one (SVG cannot go into a PDF): otherwise null and a lettered mark is drawn */
function logoBytes(s) {
  const u = String(s.app_logo || '');
  if (!/^\/uploads\/[\w./-]+\.(png|jpe?g)$/i.test(u)) return null;
  try { return fs.readFileSync(path.join(uploadDir, u.replace('/uploads/', ''))); } catch { return null; }
}

/**
 * Branded invoice: the app's colour and logo, the contact details, a status badge, a clear totals box,
 * how to pay while a manual payment is pending, and a footer. inv.currencyCode is used when the symbol cannot be printed.
 */
async function invoicePdf(inv) {
  const s = await settings.all();
  const brand = hexOr(s.panel_color, '#6d5dfc');
  const sym = String(inv.currency ?? '$'); const cur = latin(sym) ? sym : `${inv.currencyCode || 'Rs'} `;
  const m = (v) => `${cur}${cash(v)}`;
  const name = String(inv.billTo?.name || '').replace(/\s*[-–]\s*$/, '').trim() || '-';
  const status = String(inv.status || '').toLowerCase();
  const badge = ['paid', 'success', 'completed', 'approved'].includes(status) ? ['PAID', '#16a34a'] : ['pending', 'processing', 'unpaid', ''].includes(status) ? ['PENDING', '#d97706'] : [status.toUpperCase(), '#6b7280'];
  const logo = logoBytes(s);
  return pdfToBuffer((doc) => {
    const W = doc.page.width;
    // header band with a soft decoration
    doc.rect(0, 0, W, 128).fill(brand);
    doc.save().fillOpacity(0.12).fillColor('#ffffff').circle(W - 40, 20, 110).fill().circle(W - 150, 140, 60).fill().restore();
    doc.roundedRect(48, 30, 46, 46, 12).fill('#ffffff');
    if (logo) { try { doc.image(logo, 54, 36, { fit: [34, 34], align: 'center', valign: 'center' }); } catch { /* unreadable image: no logo */ } } else {
      doc.fillColor(brand).font('Helvetica-Bold').fontSize(22).text(String(s.app_name || 'N').trim().charAt(0).toUpperCase(), 48, 42, { width: 46, align: 'center' });
    }
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(s.app_name || 'NFC Profile', 106, 34, { width: 280 });
    doc.font('Helvetica').fontSize(9).fillOpacity(0.9).text([s.email, s.phone && `+${s.region_code || ''} ${s.phone}`.trim(), s.address].filter(Boolean).join('   |   '), 106, 60, { width: 300 }).fillOpacity(1);
    doc.font('Helvetica-Bold').fontSize(28).text('INVOICE', 340, 30, { width: W - 340 - 48, align: 'right' });
    doc.font('Helvetica').fontSize(11).text(`#${inv.number}`, 340, 68, { width: W - 340 - 48, align: 'right' });
    // status badge
    const bw = 78; doc.roundedRect(W - 48 - bw, 142, bw, 22, 11).fill(badge[1]);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text(badge[0], W - 48 - bw, 149, { width: bw, align: 'center' });
    // billed to / details
    const y = 150;
    doc.fillColor(brand).font('Helvetica-Bold').fontSize(8.5).text('BILLED TO', 48, y).text('DETAILS', 330, y);
    doc.fillColor('#1f2937').font('Helvetica-Bold').fontSize(13).text(name, 48, y + 16, { width: 260 });
    doc.font('Helvetica').fontSize(10).fillColor('#4b5563').text([inv.billTo?.email, inv.billTo?.address].filter(Boolean).join('\n'), 48, y + 36, { width: 260 });
    const dl = (k, v, yy) => { doc.fillColor('#6b7280').font('Helvetica').fontSize(10).text(k, 330, yy, { width: 70 }); doc.fillColor('#1f2937').font('Helvetica-Bold').text(v, 400, yy, { width: 100 }); };
    dl('Date', dayjs(inv.date).format('DD MMM YYYY'), y + 18); dl('Invoice', `#${inv.number}`, y + 34); dl('Payment', String(inv.method || '-').replace(/^./, (c) => c.toUpperCase()), y + 50);
    // items
    let ty = 262;
    doc.roundedRect(48, ty, 499, 28, 8).fill(brand);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9.5)
      .text('DESCRIPTION', 62, ty + 9).text('QTY', 320, ty + 9, { width: 40, align: 'right' }).text('PRICE', 372, ty + 9, { width: 80, align: 'right' }).text('AMOUNT', 462, ty + 9, { width: 76, align: 'right' });
    ty += 36; let zebra = false;
    for (const it of inv.items) {
      if (ty > 690) { doc.addPage(); ty = 56; }
      if (zebra) doc.save().rect(48, ty - 6, 499, 28).fillOpacity(0.06).fill(brand).restore();
      zebra = !zebra;
      doc.fillColor('#1f2937').font('Helvetica').fontSize(10.5).text(it.description, 62, ty, { width: 250 }).text(String(it.qty), 320, ty, { width: 40, align: 'right' })
        .text(m(it.price), 372, ty, { width: 80, align: 'right' }).text(m(it.price * it.qty), 462, ty, { width: 76, align: 'right' });
      ty += Math.max(28, doc.heightOfString(it.description, { width: 250 }) + 12);
    }
    // totals
    ty += 8;
    const row = (label, val) => { doc.fillColor('#4b5563').font('Helvetica').fontSize(10.5).text(label, 330, ty, { width: 120, align: 'right' }); doc.fillColor('#1f2937').text(val, 462, ty, { width: 76, align: 'right' }); ty += 20; };
    row('Subtotal', m(inv.subtotal));
    if (Number(inv.discount) > 0) row('Discount', `-${m(inv.discount)}`);
    if (Number(inv.taxAmount) > 0) row(inv.taxName || 'Tax', m(inv.taxAmount));
    if (Number(inv.delivery) > 0) row('Delivery', m(inv.delivery));
    ty += 4; doc.roundedRect(318, ty, 229, 36, 10).fill(brand);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12).text('TOTAL', 332, ty + 12).fontSize(15).text(m(inv.total), 380, ty + 10, { width: 158, align: 'right' });
    ty += 56;
    // how to pay while a manual payment is waiting
    const guide = badge[0] === 'PENDING' && String(inv.method || '') === 'manual' ? plain(s.manual_payment_guide) : '';
    if (guide) {
      const h = Math.min(130, doc.heightOfString(guide, { width: 440 }) + 44);
      if (ty + h > 760) { doc.addPage(); ty = 56; }
      doc.save().roundedRect(48, ty, 499, h, 10).fillOpacity(0.06).fill(brand).restore();
      doc.fillColor(brand).font('Helvetica-Bold').fontSize(9).text('HOW TO PAY', 64, ty + 14);
      doc.fillColor('#374151').font('Helvetica').fontSize(10).text(guide, 64, ty + 30, { width: 440, height: h - 38, ellipsis: true });
    }
    // footer on the last page
    doc.page.margins.bottom = 0; // text this low would otherwise start a new page
    const fy = doc.page.height - 70;
    doc.moveTo(48, fy).lineTo(547, fy).lineWidth(1.5).strokeColor(brand).stroke();
    doc.fillColor('#1f2937').font('Helvetica-Bold').fontSize(10).text('Thank you for your business.', 48, fy + 12, { align: 'center', width: 499, lineBreak: false });
    doc.fillColor('#6b7280').font('Helvetica').fontSize(8.5).text([s.app_name, s.email, s.phone && `+${s.region_code || ''} ${s.phone}`.trim()].filter(Boolean).join('   |   '), 48, fy + 28, { align: 'center', width: 499, lineBreak: false });
  });
}

/** Plan brochure PDF (plan comparison sheet users can download) */
async function planPdf(plan, featureLabels) {
  const s = await settings.all();
  const cur = plan.currency?.currency_icon || '$';
  return pdfToBuffer((doc) => {
    header(doc, s, plan.name.toUpperCase(), 'Subscription plan');
    doc.fontSize(30).font('Helvetica-Bold').fillColor('#6d5dfc').text(`${cur}${Number(plan.price).toFixed(2)}`, 48, 140);
    doc.fontSize(11).font('Helvetica').fillColor('#8b8ba7').text(plan.custom_duration_days ? `for ${plan.custom_duration_days} days` : plan.frequency === 'unlimited' ? 'lifetime' : `per ${plan.frequency === 'yearly' ? 'year' : 'month'}`, 48, 178);
    let y = 215;
    const line = (t, on = true) => { if (y > 770) { doc.addPage(); y = 56; } /* a long list continues on a new page instead of running off the sheet */ doc.fillColor(on ? '#16a34a' : '#c4c4d4').font('Helvetica-Bold').text(on ? '+' : '-', 48, y).fillColor(on ? '#27273a' : '#a0a0b8').font('Helvetica').text(t, 66, y); y += 20; };
    line(`${plan.no_of_vcards} profiles`); line(`${plan.trial_days || 0} trial days`); line(`${plan.storage_limit} MB storage`);
    line(plan.no_of_visitors ? `${plan.no_of_visitors} card visits per period` : 'Unlimited card visits');
    if (Number(plan.tax_rate) > 0) line(`${plan.tax_name || 'Tax'} ${Number(plan.tax_rate)}% applies`);
    y += 8;
    for (const [k, l] of Object.entries(featureLabels)) line(l, !!plan.features?.[k]);
  });
}

/** rows: array of objects, columns: [{key,label}] */
async function exportRows(format, title, columns, rows) {
  if (format === 'csv') {
    const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
    return { body: Buffer.from(`﻿${[columns.map((c) => c.label).join(','), ...rows.map((r) => columns.map((c) => cell(r[c.key])).join(','))].join('\r\n')}`), type: 'text/csv; charset=utf-8', ext: 'csv' };
  }
  if (format === 'xlsx' || format === 'xls') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(title.slice(0, 30));
    ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, c.label.length + 4) }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6D5DFC' } };
    rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? '']))));
    return { body: Buffer.from(await wb.xlsx.writeBuffer()), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
  }
  const s = await settings.all();
  const body = await pdfToBuffer((doc) => {
    header(doc, s, title.toUpperCase(), dayjs().format('DD MMM YYYY'));
    let y = 140;
    const w = 499 / columns.length;
    doc.rect(48, y, 499, 22).fill('#f2f0ff'); doc.fillColor('#27273a').font('Helvetica-Bold').fontSize(9);
    columns.forEach((c, i) => doc.text(c.label, 52 + i * w, y + 7, { width: w - 8 }));
    y += 28; doc.font('Helvetica');
    for (const r of rows) {
      if (y > 780) { doc.addPage(); y = 48; }
      const h = Math.max(...columns.map((c) => doc.heightOfString(String(r[c.key] ?? ''), { width: w - 8 })));
      columns.forEach((c, i) => doc.text(String(r[c.key] ?? ''), 52 + i * w, y, { width: w - 8 }));
      y += h + 8;
    }
  });
  return { body, type: 'application/pdf', ext: 'pdf' };
}

module.exports = { invoicePdf, planPdf, exportRows };
