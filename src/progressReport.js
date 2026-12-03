// Builds the "Download PDF" progress report for one student and one date range.
// Kept separate from main.js and loaded only when a teacher taps the button,
// so the PDF library doesn't slow down the app for everyone else.
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

// Same colors as the app (src/style.css)
const INK = [35, 48, 74];
const INK_SOFT = [90, 102, 128];
const RULE = [220, 227, 239];
const HAPPY = [47, 158, 91];

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : "–");

// Happy/okay/tough counts for every rating whose key passes `keep`
function tally(ratingMaps, keep) {
  const t = { happy: 0, okay: 0, tough: 0 };
  ratingMaps.forEach((ratings) => {
    Object.entries(ratings || {}).forEach(([key, value]) => {
      if (!keep(key)) return;
      if (value === 2) t.happy++;
      else if (value === 1) t.okay++;
      else if (value === 0) t.tough++;
    });
  });
  t.rated = t.happy + t.okay + t.tough;
  return t;
}

// Monday of the week a date falls in, as "YYYY-MM-DD"
function weekOf(key) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}

/**
 * data = {
 *   studentName, schoolId, goal, goalLine,   // goalLine e.g. "4 weeks · Nov 2 – Nov 29 · goal period is over"
 *   rangeName, rangeLabel, start, end,       // "Goal period", "Nov 2 – Nov 29", "2026-11-02", "2026-11-29"
 *   rows: [{ key, skipped, skipReason, skipNote, happy, okay, tough, rated, pct }],  // school days, oldest first
 *   ratingsByDay: Map<dateKey, ratings>,     // skipped days already left out
 *   periods, categories,                     // the chart's current rows and columns
 *   notes: [{ key, period, text }],
 *   generatedBy                              // the teacher's email
 * }
 */
export function buildProgressReport(data) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 48; // page margin
  const contentW = pageW - M * 2;
  let y = M;

  const fmt = (key, opts) => {
    const [yy, mm, dd] = key.split("-").map(Number);
    return new Date(yy, mm - 1, dd).toLocaleDateString("en-US", opts);
  };
  const dayLabel = (key) => fmt(key, { weekday: "short", month: "short", day: "numeric" });

  const text = (str, x, yy, { size = 10, bold = false, color = INK, align } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(str, x, yy, align ? { align } : undefined);
  };
  const ensureRoom = (h) => {
    if (y + h > pageH - M) { doc.addPage(); y = M; }
  };
  const heading = (str) => {
    ensureRoom(40);
    y += 10;
    text(str, M, y, { size: 13, bold: true });
    y += 8;
  };
  const tableDefaults = {
    margin: { left: M, right: M },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: RULE, lineWidth: 0.5, cellPadding: 4 },
    headStyles: { fillColor: [244, 246, 250], textColor: INK, fontStyle: "bold" },
  };

  // ----- Title block -----
  text("Behavior Chart progress report", M, y, { size: 10, color: INK_SOFT });
  y += 22;
  text(data.studentName || "Student", M, y, { size: 20, bold: true });
  if (data.schoolId) text(`Student ID ${data.schoolId}`, pageW - M, y, { size: 10, color: INK_SOFT, align: "right" });
  y += 18;
  if (data.goal) {
    const goalLines = doc.splitTextToSize(`Goal: ${data.goal}`, contentW);
    text(goalLines, M, y, { size: 11 });
    y += goalLines.length * 14;
  }
  if (data.goalLine) { text(data.goalLine, M, y, { size: 10, color: INK_SOFT }); y += 14; }
  text(`Report covers: ${data.rangeName} (${data.rangeLabel})`, M, y, { size: 10, color: INK_SOFT });
  y += 10;
  doc.setDrawColor(...RULE);
  doc.setLineWidth(1);
  doc.line(M, y, pageW - M, y);
  y += 22;

  // ----- Summary tiles -----
  const rows = data.rows;
  const charted = rows.filter((r) => r.rated);
  const skippedCount = rows.filter((r) => r.skipped).length;
  const countable = rows.length - skippedCount;
  const all = charted.reduce((t, r) => ({ happy: t.happy + r.happy, okay: t.okay + r.okay, tough: t.tough + r.tough, rated: t.rated + r.rated }),
    { happy: 0, okay: 0, tough: 0, rated: 0 });
  const best = charted.reduce((b, r) => (!b || r.pct > b.pct ? r : b), null);

  const tiles = [
    ["Happy faces", pct(all.happy, all.rated), all.rated ? `${all.happy} of ${all.rated} rated boxes` : "No ratings yet"],
    ["Days charted", `${charted.length}`, `of ${countable} school day${countable === 1 ? "" : "s"}${skippedCount ? ` · ${skippedCount} skipped` : ""}`],
    ["Best day", best ? pct(best.happy, best.rated) : "–", best ? dayLabel(best.key) : "No ratings yet"],
    ["All ratings", `${all.rated}`, `${all.happy} happy · ${all.okay} okay · ${all.tough} tough`],
  ];
  const gap = 10;
  const tileW = (contentW - gap * (tiles.length - 1)) / tiles.length;
  const tileH = 72;
  tiles.forEach(([label, value, note], i) => {
    const x = M + i * (tileW + gap);
    doc.setFillColor(244, 246, 250);
    doc.roundedRect(x, y, tileW, tileH, 6, 6, "F");
    text(label, x + 10, y + 16, { size: 9, color: INK_SOFT });
    text(value, x + 10, y + 38, { size: 18, bold: true });
    doc.setFontSize(7.5);
    text(doc.splitTextToSize(note, tileW - 20).slice(0, 2), x + 10, y + 53, { size: 7.5, color: INK_SOFT });
  });
  y += tileH + 14;

  // ----- Daily column chart -----
  if (rows.length) {
    heading("Happy share per school day");
    const chartH = 150;
    ensureRoom(chartH + 30);
    const left = M + 30;
    const plotW = pageW - M - left;
    const top = y + 6;
    const base = top + chartH;
    [0, 25, 50, 75, 100].forEach((p) => {
      const ly = base - (chartH * p) / 100;
      doc.setDrawColor(...(p === 0 ? INK_SOFT : RULE));
      doc.setLineWidth(p === 0 ? 0.8 : 0.5);
      doc.line(left, ly, left + plotW, ly);
      text(`${p}%`, left - 6, ly + 3, { size: 7.5, color: INK_SOFT, align: "right" });
    });
    const slot = plotW / rows.length;
    const barW = Math.max(2, Math.min(22, slot - 3));
    const labelEvery = Math.max(1, Math.ceil(34 / slot));
    rows.forEach((r, i) => {
      const cx = left + slot * i + slot / 2;
      if (r.skipped) {
        doc.setFillColor(238, 241, 246);
        doc.rect(cx - barW / 2, top, barW, chartH, "F");
      } else if (r.rated) {
        const h = Math.max((r.happy / r.rated) * chartH, r.happy ? 1.5 : 0);
        doc.setFillColor(...HAPPY);
        if (h) doc.rect(cx - barW / 2, base - h, barW, h, "F");
      } else {
        doc.setDrawColor(...INK_SOFT);
        doc.setLineWidth(1.2);
        doc.line(cx - 3, base - 4, cx + 3, base - 4);
      }
      if (i % labelEvery === 0) text(fmt(r.key, { month: "short", day: "numeric" }), cx, base + 12, { size: 7, color: INK_SOFT, align: "center" });
    });
    y = base + 24;
    text("Green = share of that day's ratings that were happy.  Light gray column = skipped day.  Dash = school day not charted.", M, y, { size: 7.5, color: INK_SOFT });
    y += 8;
  }

  // ----- By week -----
  const weeks = new Map();
  rows.forEach((r) => {
    const monday = weekOf(r.key);
    const k = monday.toDateString();
    if (!weeks.has(k)) weeks.set(k, { monday, days: 0, charted: 0, skipped: 0, happy: 0, okay: 0, tough: 0, rated: 0 });
    const w = weeks.get(k);
    w.days++;
    if (r.skipped) w.skipped++;
    if (r.rated) { w.charted++; w.happy += r.happy; w.okay += r.okay; w.tough += r.tough; w.rated += r.rated; }
  });
  if (weeks.size > 1) {
    heading("By week");
    autoTable(doc, {
      ...tableDefaults,
      startY: y,
      head: [["Week of", "Days charted", "Happy", "Okay", "Tough", "Happy share"]],
      body: [...weeks.values()].map((w) => [
        w.monday.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        `${w.charted} of ${w.days - w.skipped}${w.skipped ? ` (${w.skipped} skipped)` : ""}`,
        w.happy, w.okay, w.tough, pct(w.happy, w.rated),
      ]),
      columnStyles: { 5: { fontStyle: "bold" } },
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // ----- By behavior and by subject -----
  const ratingMaps = [...data.ratingsByDay.values()];
  const breakdown = (title, label, names, keep) => {
    if (!names.length) return;
    heading(title);
    autoTable(doc, {
      ...tableDefaults,
      startY: y,
      head: [[label, "Happy", "Okay", "Tough", "Happy share"]],
      body: names.map((name) => {
        const t = tally(ratingMaps, (key) => keep(key, name));
        return [name, t.happy, t.okay, t.tough, pct(t.happy, t.rated)];
      }),
      columnStyles: { 0: { cellWidth: 200 }, 4: { fontStyle: "bold" } },
    });
    y = doc.lastAutoTable.finalY + 10;
  };
  breakdown("By behavior", "Behavior", data.categories, (key, name) => key.endsWith(`__${name}`));
  breakdown("By subject", "Subject", data.periods, (key, name) => key.startsWith(`${name}__`));

  // ----- Every school day -----
  heading("Day by day");
  autoTable(doc, {
    ...tableDefaults,
    startY: y,
    head: [["Date", "Happy", "Okay", "Tough", "Happy share", "Notes"]],
    body: rows.map((r) => {
      if (r.skipped) {
        return [dayLabel(r.key), { content: `Skipped: ${r.skipReason}${r.skipNote ? ` (${r.skipNote})` : ""}`, colSpan: 5, styles: { textColor: INK_SOFT, fontStyle: "italic" } }];
      }
      const dayNotes = data.notes.filter((n) => n.key === r.key && n.text).map((n) => `${n.period}: ${n.text}`).join("\n");
      if (!r.rated) return [dayLabel(r.key), { content: dayNotes || "Not charted", colSpan: 5, styles: { textColor: INK_SOFT } }];
      return [dayLabel(r.key), r.happy, r.okay, r.tough, pct(r.happy, r.rated), dayNotes];
    }),
    columnStyles: { 0: { cellWidth: 82 }, 1: { cellWidth: 40 }, 2: { cellWidth: 40 }, 3: { cellWidth: 40 }, 4: { cellWidth: 62, fontStyle: "bold" } },
  });

  // ----- Footer on every page -----
  const made = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    text(`${data.studentName} · ${data.rangeLabel} · made ${made}${data.generatedBy ? ` by ${data.generatedBy}` : ""}`, M, pageH - 24, { size: 7.5, color: INK_SOFT });
    text(`Page ${p} of ${pages}`, pageW - M, pageH - 24, { size: 7.5, color: INK_SOFT, align: "right" });
  }
  return doc;
}

// File name like "Maya R progress 2026-11-02 to 2026-11-29.pdf"
export function reportFileName(studentName, start, end) {
  const safe = (studentName || "Student").replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Student";
  return `${safe} progress ${start} to ${end}.pdf`;
}

export function downloadProgressReport(data) {
  buildProgressReport(data).save(reportFileName(data.studentName, data.start, data.end));
}
