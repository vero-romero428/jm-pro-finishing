// PDFs for invoices and estimates. Same look as the original invoice:
// logo + address, big title, navy rules (no filled blocks), notes, thank-you footer.

function unitLabel(unit, qty) {
  if (unit === "Hours") return qty === 1 ? "hr" : "hrs";
  if (unit === "Sq ft") return "sq ft";
  return "";
}

function pdfLine(l) {
  const desc = l.desc && l.desc !== l.service ? l.desc : "";
  const flat = l.unit === "Flat";
  return {
    title: l.service || (desc.length > 60 || desc.includes("\n") ? "Work" : desc) || "Work",
    sub: l.service ? desc : (desc.length > 60 || desc.includes("\n") ? desc : ""),
    qty: flat ? "" : (fmtQty(l.qty) + (unitLabel(l.unit, l.qty) ? " " + unitLabel(l.unit, l.qty) : "")),
    price: flat ? "" : money(l.price),
    amount: money(lineAmount(l))
  };
}

// Weekly hours invoice → exactly the old layout (Hours / Rate columns, work period).
// One-off / from estimate → Qty / Price columns, job address.
function invoicePdfData(inv, lines) {
  const weekly = inv.type === "Weekly hours";
  const meta = [["Invoice #", String(inv.number)], ["Issue date", fmtMed(fromIso(inv.issued))], ["Due date", fmtMed(fromIso(inv.due))]];
  let right = null;
  if (weekly) {
    const mon = fromIso(inv.weekOf);
    const end = inv.periodEnd ? fromIso(inv.periodEnd) : addDays(mon, 4);
    right = { label: "WORK PERIOD", lines: [fmtMed(mon) + " – " + fmtMed(end)] };
  } else if (inv.jobAddress) right = { label: "JOB ADDRESS", lines: inv.jobAddress.split("\n") };
  const notes = [];
  if (inv.notes) notes.push(inv.notes);
  if (S.lateNote) notes.push(S.lateNote);
  if (S.payment) notes.push("How to pay: " + S.payment);
  if (S.hstNumber) notes.push("GST/HST Registration Number: " + S.hstNumber);
  const totals = [];
  if (weekly) totals.push(["Total hours", fmtHrs(inv.hours)]);
  totals.push(["Subtotal", money(inv.subtotal)], ["HST (" + S.taxRate + "%)", money(inv.tax)]);
  return {
    title: "INVOICE", meta,
    left: { label: "BILL TO", lines: [inv.client] }, right,
    cols: weekly ? ["Description", "Hours", "Rate", "Amount"] : ["Description", "Qty", "Price", "Amount"],
    lines: lines.map(l => weekly ? { title: l.service || l.desc, sub: "", qty: fmtHrs(l.qty), price: money(l.price), amount: money(lineAmount(l)) } : pdfLine(l)),
    totals, grandLabel: "Amount due (CAD)", grand: money(inv.total), notes
  };
}

function estimatePdfData(est, lines) {
  const notes = [];
  if (est.notes) notes.push(est.notes);
  if (S.estimateTerms) notes.push(S.estimateTerms);
  if (est.lateTerms && S.estimateLate) notes.push(S.estimateLate);
  const c = clientInfo(est.client);
  const left = [est.client];
  if (c && c.email) left.push(c.email);
  if (c && c.phone) left.push(c.phone);
  return {
    title: "ESTIMATE",
    meta: [["Estimate #", est.label], ["Date", fmtMed(fromIso(est.issued))], ["Valid until", fmtMed(fromIso(est.validUntil))]],
    left: { label: "PREPARED FOR", lines: left },
    right: est.jobAddress ? { label: "JOB ADDRESS", lines: est.jobAddress.split("\n") } : null,
    cols: ["Description", "Qty", "Price", "Amount"],
    lines: lines.map(pdfLine),
    totals: [["Subtotal", money(est.subtotal)], ["HST (" + S.taxRate + "%)", money(est.tax)]],
    grandLabel: "Estimate total (CAD)", grand: money(est.total), notes
  };
}

function buildPdf(d) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = 612, M = 48, R = W - M;
  const NAVY = [14, 52, 64], GREEN = [51, 180, 104], GREY = [96, 112, 120], LINE = [214, 222, 224], INK = [20, 34, 40];
  const txt = (s, x, y, o) => doc.text(String(s), x, y, o);
  const font = (style, size, color) => { doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...(color || INK)); };
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const newPage = () => { doc.addPage(); doc.setFillColor(...GREEN); doc.rect(0, 0, W, 6, "F"); return 60; };

  doc.setFillColor(...GREEN); doc.rect(0, 0, W, 6, "F");
  const logoW = 170, logoH = logoW * LOGO_RATIO;
  doc.addImage(LOGO_WHITE, "PNG", M, 34, logoW, logoH);
  let y = 34 + logoH + 22;
  font("bold", 11, NAVY); txt(S.business, M, y); y += 14;
  font("normal", 9.5, GREY);
  String(S.address).split("\n").map(s => s.trim()).filter(Boolean).forEach(line => { txt(line, M, y); y += 12.5; });

  font("bold", 26, NAVY); txt(d.title, R, 58, { align: "right" });
  let my = 84;
  d.meta.forEach(([k, v]) => {
    font("normal", 9.5, GREY); txt(k, R - 110, my, { align: "right" });
    font("bold", 9.5, INK); txt(v, R, my, { align: "right" });
    my += 15;
  });

  y = Math.max(y, my) + 18;
  doc.setDrawColor(...LINE); doc.setLineWidth(0.75); doc.line(M, y, R, y); y += 20;
  font("bold", 8, GREY); txt(d.left.label, M, y); if (d.right) txt(d.right.label, W / 2, y);
  y += 15;
  let ly = y, ry = y;
  d.left.lines.filter(Boolean).forEach((s, i) => { font(i ? "normal" : "bold", i ? 10 : 12, INK); txt(s, M, ly); ly += i ? 13 : 15; });
  if (d.right) d.right.lines.map(s => s.trim()).filter(Boolean).forEach(s => {
    font("normal", 10.5, INK); const w = doc.splitTextToSize(s, R - W / 2); doc.text(w, W / 2, ry); ry += w.length * 13;
  });
  y = Math.max(ly, ry) + 15;

  const cols = { desc: M, qty: R - 190, rate: R - 95, amt: R };
  const descW = cols.qty - M - 60;
  font("bold", 10, NAVY);
  txt(d.cols[0], cols.desc, y); txt(d.cols[1], cols.qty, y, { align: "right" }); txt(d.cols[2], cols.rate, y, { align: "right" }); txt(d.cols[3], cols.amt, y, { align: "right" });
  doc.setDrawColor(...NAVY); doc.setLineWidth(1.5); doc.line(M, y + 9, R, y + 9);
  y += 30;
  d.lines.forEach(l => {
    const sub = l.sub ? doc.splitTextToSize(clean(l.sub), descW) : [];
    if (y + sub.length * 12 > 640) y = newPage();
    font("normal", 11, INK);
    txt(l.title, cols.desc, y);
    txt(l.qty, cols.qty, y, { align: "right" });
    txt(l.price, cols.rate, y, { align: "right" });
    txt(l.amount, cols.amt, y, { align: "right" });
    if (sub.length) { font("normal", 9.5, GREY); doc.text(sub, cols.desc, y + 14); }
    const h = sub.length * 12;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.75); doc.line(M, y + 11 + h, R, y + 11 + h);
    y += 28 + h;
  });

  y += 6;
  if (y > 600) y = newPage();
  const tl = R - 220;
  d.totals.forEach(([label, val]) => { font("normal", 10.5, GREY); txt(label, tl, y); font("normal", 10.5, INK); txt(val, R, y, { align: "right" }); y += 18; });
  y += 2;
  doc.setDrawColor(...NAVY); doc.setLineWidth(1.5); doc.line(tl, y, R, y);
  y += 24;
  font("bold", 12, NAVY); txt(d.grandLabel, tl, y);
  font("bold", 18, NAVY); txt(d.grand, R, y, { align: "right" });
  y += 44;

  const notes = d.notes.map(clean).filter(Boolean);
  if (notes.length) {
    if (y > 620) y = newPage();
    doc.setDrawColor(...LINE); doc.setLineWidth(0.75); doc.line(M, y, R, y); y += 18;
    font("bold", 8, GREY); txt("NOTES", M, y); y += 15;
    font("normal", 9, GREY);
    notes.forEach(n => { const w = doc.splitTextToSize(n, R - M); if (y + w.length * 11.5 > 720) { y = newPage(); font("normal", 9, GREY); } doc.text(w, M, y); y += w.length * 11.5 + 3; });
  }

  font("bold", 12, NAVY); txt("Thank you for choosing " + S.business + ".", W / 2, 735, { align: "center" });
  doc.setFillColor(...GREEN); doc.rect(0, 786, W, 6, "F");
  return doc;
}
