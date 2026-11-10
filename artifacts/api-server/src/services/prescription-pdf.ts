import { PDFDocument, rgb, StandardFonts, PDFPage, PDFFont } from "pdf-lib";
import fs from "fs";
import path from "path";
import QRCode from "qrcode";
import { uploadFile as supabaseUpload, uploadPrivateCaseFile } from "./supabase-storage";

export interface PrescriptionPdfData {
  bookingId: string;
  bookingNumber: string;
  approvedAt: Date;
  approverIp: string;
  reviewNumber?: number;
  referringFacility: string | null;
  referringPhysician: string | null;
  onCallDoctorName: string | null;
  onCallDoctorDesignation: string | null;
  patientName: string;
  patientAge: number;
  patientGender: string | null;
  uhidIpNumber: string | null;
  patientContact: string | null;
  patientWeight: string | null;
  patientAllergies: string | null;
  patientAllergyNotSpecified: boolean;
  patientComorbidities?: string | null;
  consultantName: string;
  consultantSpecialization: string | null;
  consultantQualification: string | null;
  consultantRegistrationNo: string | null;
  consultantYearsExperience: number | null;
  consultantAffiliation: string | null;
  consultantSignatureUrl: string | null;
  clinicalHistory: string | null;
  examination: string | null;
  investigations: string | null;
  diagnosis: string | null;
  physicianNotes: string | null;
  treatmentPlan: string | null;
  followUp: string | null;
  advice?: string | null;
  documentMode?: "case-file-advisory";
  verificationUrl?: string;
  prescriptionTrail?: Array<{
    label: string;
    approvedAt: Date;
    diagnosis: string | null;
    physicianNotes: string | null;
    treatmentPlan: string | null;
    advice: string | null;
    followUp: string | null;
  }>;
}

const RED = rgb(0.545, 0, 0);
const DARK = rgb(0.1, 0.1, 0.1);
const GREY = rgb(0.45, 0.45, 0.45);
const LIGHT_GREY = rgb(0.65, 0.65, 0.65);
const SECTION_BG = rgb(0.97, 0.96, 0.95);
const LINE_COLOR = rgb(0.82, 0.82, 0.82);
const WHITE = rgb(1, 1, 1);
const GREEN = rgb(0.1, 0.55, 0.25);
const GREEN_BG = rgb(0.93, 0.98, 0.94);

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 50;
const CONTENT_W = PAGE_W - 2 * MARGIN;

/** Strip any leading "Dr." prefix so we never output "Dr. Dr. Name" */
function cleanDrPrefix(name: string): string {
  return name.replace(/^dr\.\s*/i, "").trim();
}

function sanitize(text: string): string {
  return (text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/[\u2018\u2019\u02BB\u02BC\u02BD\u02BE\u02BF\u02C8\u0060\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[\u2022\u2023\u25E6]/g, "*")
    .replace(/[^\x09\x0A\x20-\x7E\u00A1-\u00FF]/g, "?");
}

function sanitizeOneLine(text: string): string {
  return sanitize(text).replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
}

function wrapText(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const clean = sanitize(text);
  const paragraphs = clean.split("\n");
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (para.trim() === "") { lines.push(""); continue; }
    const words = para.split(/\s+/).filter(Boolean);
    let cur = "";
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

function drawHLine(page: PDFPage, y: number, color = LINE_COLOR, thickness = 0.5) {
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness, color });
}

function drawSectionTitle(page: PDFPage, title: string, y: number, font: PDFFont): number {
  page.drawRectangle({ x: MARGIN, y: y - 2, width: CONTENT_W, height: 16, color: SECTION_BG });
  page.drawRectangle({ x: MARGIN, y: y - 2, width: 4, height: 16, color: RED });
  page.drawText(title, { x: MARGIN + 12, y: y + 3, size: 9.5, font, color: RED });
  return y - 22;
}

function drawLabelValue(
  page: PDFPage, label: string, value: string, y: number,
  fontNorm: PDFFont, fontBold: PDFFont, labelW = 150
): number {
  page.drawText(label, { x: MARGIN + 10, y, size: 9, font: fontNorm, color: GREY });
  const wrapped = wrapText(value || "-", fontNorm, 9, CONTENT_W - labelW - 10);
  for (let i = 0; i < wrapped.length; i++) {
    page.drawText(wrapped[i], { x: MARGIN + labelW, y: y - i * 13, size: 9, font: fontBold, color: DARK });
  }
  return y - Math.max(1, wrapped.length) * 13 - 2;
}

function drawMultilineText(page: PDFPage, text: string, y: number, font: PDFFont): number {
  const lines = wrapText(text, font, 9, CONTENT_W - 20);
  for (const line of lines) {
    page.drawText(line, { x: MARGIN + 10, y, size: 9, font, color: DARK });
    y -= 13;
  }
  return y - 4;
}

/** History alone supports long unbroken words; leave other PDF fields unchanged. */
function wrapPatientHistory(text: string, font: PDFFont): string[] {
  const maxWidth = CONTENT_W - 20;
  const lines: string[] = [];
  for (const paragraph of sanitize(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (font.widthOfTextAtSize(word, 9) > maxWidth) {
        if (line) lines.push(line);
        line = "";
        let width = 0;
        for (const character of word) {
          const characterWidth = font.widthOfTextAtSize(character, 9);
          if (width + characterWidth > maxWidth && line) {
            lines.push(line);
            line = "";
            width = 0;
          }
          line += character;
          width += characterWidth;
        }
      } else {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, 9) > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawPatientMedicalHistory(
  doc: PDFDocument, pages: PDFPage[], page: PDFPage, y: number,
  history: string, font: PDFFont, fontBold: PDFFont,
): [PDFPage, number] {
  const originalPage = page;
  [page, y] = needsNewPage(doc, pages, page, y, 42);
  if (page !== originalPage) {
    y = drawSectionTitle(page, "PATIENT DETAILS (CONTINUED)", y, fontBold);
  }
  const drawLabel = (continued: boolean) => {
    page.drawText(`Comorbidities / Past Illness${continued ? " (continued)" : ""}`, {
      x: MARGIN + 10, y, size: 9, font, color: GREY,
    });
    y -= 15;
  };
  drawLabel(false);
  for (const line of wrapPatientHistory(history, fontBold)) {
    if (y < 62) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      y = drawSectionTitle(page, "PATIENT DETAILS (CONTINUED)", PAGE_H - 40, fontBold);
      drawLabel(true);
    }
    page.drawText(line, { x: MARGIN + 10, y, size: 9, font: fontBold, color: DARK });
    y -= 13;
  }
  // Leave sufficient space for the existing specialist block after added history.
  return needsNewPage(doc, pages, page, y - 4, 180);
}

function drawPaginatedTrailField(
  doc: PDFDocument,
  pages: PDFPage[],
  page: PDFPage,
  y: number,
  title: string,
  text: string,
  font: PDFFont,
  fontBold: PDFFont,
): [PDFPage, number] {
  const lines = wrapText(text, font, 9, CONTENT_W - 20);
  [page, y] = needsNewPage(doc, pages, page, y, 42);
  y = drawSectionTitle(page, title.toUpperCase(), y, fontBold);

  for (const line of lines) {
    if (y < 62) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      y = PAGE_H - 40;
      y = drawSectionTitle(page, `${title.toUpperCase()} (CONTINUED)`, y, fontBold);
    }
    page.drawText(line, { x: MARGIN + 10, y, size: 9, font, color: DARK });
    y -= 13;
  }
  return [page, y - 6];
}

async function loadLogoBytes(): Promise<Uint8Array | null> {
  // Prefer the rusty-red logo (dark grey + red, transparent BG — visible on light headers)
  const preferred = path.join(process.cwd(), "attached_assets", "Perfusion_rusty_red_logo_transparent_1779192329721.png");
  if (fs.existsSync(preferred)) return fs.readFileSync(preferred);
  // Fallback to older logo
  const fallback = path.join(process.cwd(), "attached_assets", "Pitchdeck_logo_1769590061051.png");
  if (fs.existsSync(fallback)) return fs.readFileSync(fallback);
  return null;
}

async function generateQRCodeBytes(url: string): Promise<Uint8Array> {
  const buf = await QRCode.toBuffer(url, { width: 90, margin: 1, color: { dark: "#1a1a1a", light: "#ffffff" } });
  return new Uint8Array(buf);
}

function needsNewPage(doc: PDFDocument, pages: PDFPage[], curPage: PDFPage, y: number, needed: number): [PDFPage, number] {
  if (y - needed < 60) {
    const newPage = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(newPage);
    return [newPage, PAGE_H - 40];
  }
  return [curPage, y];
}

export async function generateAndStorePrescriptionPdf(
  data: PrescriptionPdfData,
  verificationBaseUrl: string,
  options: { storage?: "public" | "private-case-file" } = {},
): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const verificationUrl = data.verificationUrl || `${verificationBaseUrl}/verify/prescription/${data.bookingId}`;
  const isCaseFileAdvisory = data.documentMode === "case-file-advisory";
  const approvalDateStr = data.approvedAt.toLocaleString("en-IN", { dateStyle: "long", timeStyle: "medium", timeZone: "Asia/Kolkata" });
  const isReview = typeof data.reviewNumber === "number";
  const summaryId = isReview
    ? `${data.bookingNumber || `PFN-${data.bookingId.substring(0, 8).toUpperCase()}`}-R${data.reviewNumber}`
    : data.bookingNumber || `PFN-${data.bookingId.substring(0, 8).toUpperCase()}`;

  // Consultant name without duplicate "Dr." prefix
  const consultantDisplayName = `Dr. ${cleanDrPrefix(data.consultantName)}`;

  const pages: PDFPage[] = [];
  let page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);

  // ── Header band ──────────────────────────────────────────────────────────────
  // Taller header (160pt) to accommodate the 2× logo.
  const HEADER_H = 160;
  // Off-white background
  page.drawRectangle({ x: 0, y: PAGE_H - HEADER_H, width: PAGE_W, height: HEADER_H, color: rgb(0.98, 0.975, 0.97) });
  // 3-pt red accent stripe along the very top edge
  page.drawRectangle({ x: 0, y: PAGE_H - 3, width: PAGE_W, height: 3, color: RED });
  // Thin separator line at the bottom of the header
  page.drawLine({ start: { x: 0, y: PAGE_H - HEADER_H }, end: { x: PAGE_W, y: PAGE_H - HEADER_H }, thickness: 0.75, color: LINE_COLOR });

  // QR code (right side), 64×64 — slightly larger to balance taller header
  const QR_SIZE = 64;
  const QR_X = PAGE_W - MARGIN - QR_SIZE;
  const QR_Y = PAGE_H - HEADER_H + (HEADER_H - QR_SIZE) / 2;

  try {
    const qrBytes = await generateQRCodeBytes(verificationUrl);
    const qrImg = await doc.embedPng(qrBytes);
    page.drawImage(qrImg, { x: QR_X, y: QR_Y, width: QR_SIZE, height: QR_SIZE });
    const qrLabel = "Scan to verify";
    const qrLW = font.widthOfTextAtSize(qrLabel, 6.5);
    page.drawText(qrLabel, { x: QR_X + (QR_SIZE - qrLW) / 2, y: PAGE_H - HEADER_H + 4, size: 6.5, font, color: LIGHT_GREY });
  } catch (err) {
    console.error("[ConsultationSummaryPDF] Failed to generate QR code:", err);
  }

  // Logo (left side of header) — 2× the previous rendered size.
  // The rusty-red logo is 3:2 (1536×1024) with padding around the mark.
  const logoBytes = await loadLogoBytes();
  if (logoBytes) {
    try {
      const logo = await doc.embedPng(logoBytes);
      const lh = HEADER_H - 8; // 152pt tall (2× the previous 76pt)
      const lw = lh * (logo.width / logo.height); // 228pt wide
      page.drawImage(logo, { x: MARGIN - 8, y: PAGE_H - HEADER_H + 4, width: lw, height: lh });
    } catch (err) {
      console.error("[ConsultationSummaryPDF] Failed to embed logo:", err);
      page.drawText("Perfusion Health Pvt Ltd", { x: MARGIN, y: PAGE_H - 85, size: 18, font: fontBold, color: RED });
    }
  } else {
    page.drawText("Perfusion Health Pvt Ltd", { x: MARGIN, y: PAGE_H - 85, size: 18, font: fontBold, color: RED });
  }

  // Title text block — vertically centred in the taller header (right of logo, left of QR)
  const titleTextX = PAGE_W - MARGIN - QR_SIZE - 14;
  const titleText = isReview ? `Clinical Advisory Review #${data.reviewNumber}` : "Digital Clinical Advisory";
  const titleW = fontBold.widthOfTextAtSize(titleText, 9.5);
  page.drawText(titleText, { x: titleTextX - titleW, y: PAGE_H - 68, size: 9.5, font: fontBold, color: DARK });
  const idText = sanitizeOneLine(`Summary ID: ${summaryId}`);
  const idW = font.widthOfTextAtSize(idText, 8);
  page.drawText(idText, { x: titleTextX - idW, y: PAGE_H - 82, size: 8, font, color: GREY });
  const modeText = "Mode: Teleconsultation";
  const modeW = font.widthOfTextAtSize(modeText, 8);
  page.drawText(modeText, { x: titleTextX - modeW, y: PAGE_H - 95, size: 8, font, color: GREY });

  let y = PAGE_H - HEADER_H - 16;

  drawHLine(page, y);
  y -= 18;

  // ── Referring info ────────────────────────────────────────────────────────────
  if (data.referringFacility || data.referringPhysician || data.onCallDoctorName) {
    const lineCount = (data.referringFacility ? 1 : 0) + (data.referringPhysician ? 1 : 0) + (data.onCallDoctorName ? 1 : 0);
    const blockH = lineCount * 14 + 8;
    page.drawRectangle({ x: MARGIN, y: y - blockH + 10, width: CONTENT_W, height: blockH, color: SECTION_BG });
    const rx = MARGIN + 10;
    if (data.referringFacility) {
      page.drawText("Referring Facility:", { x: rx, y, size: 8.5, font, color: GREY });
      page.drawText(sanitizeOneLine(data.referringFacility), { x: rx + 110, y, size: 8.5, font: fontBold, color: DARK });
      y -= 14;
    }
    if (data.referringPhysician) {
      page.drawText("Referring Physician:", { x: rx, y, size: 8.5, font, color: GREY });
      page.drawText(sanitizeOneLine(data.referringPhysician), { x: rx + 110, y, size: 8.5, font: fontBold, color: DARK });
      y -= 14;
    }
    if (data.onCallDoctorName) {
      page.drawText("Call Facilitator:", { x: rx, y, size: 8.5, font, color: GREY });
      const facilText = data.onCallDoctorDesignation
        ? `${data.onCallDoctorName} (${data.onCallDoctorDesignation})`
        : data.onCallDoctorName;
      page.drawText(sanitizeOneLine(facilText), { x: rx + 110, y, size: 8.5, font: fontBold, color: DARK });
      y -= 14;
    }
    y -= 8;
  }

  // ── Patient details ───────────────────────────────────────────────────────────
  y = drawSectionTitle(page, "PATIENT DETAILS", y, fontBold);
  y = drawLabelValue(page, "Patient Name", data.patientName, y, font, fontBold);
  const ageGender = [data.patientAge ? `${data.patientAge} yrs` : null, data.patientGender].filter(Boolean).join(" / ");
  if (ageGender) y = drawLabelValue(page, "Age / Sex", ageGender, y, font, fontBold);
  if (data.uhidIpNumber) y = drawLabelValue(page, "UHID / Hospital ID", data.uhidIpNumber, y, font, fontBold);
  if (data.patientContact) y = drawLabelValue(page, "Contact", data.patientContact, y, font, fontBold);
  if (data.patientWeight) y = drawLabelValue(page, "Weight", `${data.patientWeight} kg`, y, font, fontBold);
  if (data.patientAllergyNotSpecified) {
    y = drawLabelValue(page, "Allergies", "Not specified", y, font, fontBold);
  } else if (data.patientAllergies) {
    y = drawLabelValue(page, "Allergies", `Yes - ${data.patientAllergies}`, y, font, fontBold);
  }
  const patientHistory = data.patientComorbidities?.trim();
  if (patientHistory) {
    [page, y] = drawPatientMedicalHistory(doc, pages, page, y, patientHistory, font, fontBold);
  }
  y -= 8;

  // ── Consultant details ────────────────────────────────────────────────────────
  [page, y] = needsNewPage(doc, pages, page, y, 80);
  y = drawSectionTitle(page, "CONSULTING SPECIALIST", y, fontBold);
  y = drawLabelValue(page, "Doctor Name", consultantDisplayName, y, font, fontBold);
  if (data.consultantSpecialization) y = drawLabelValue(page, "Speciality", data.consultantSpecialization, y, font, fontBold);
  if (data.consultantQualification) y = drawLabelValue(page, "Qualification", data.consultantQualification, y, font, fontBold);
  if (data.consultantRegistrationNo) y = drawLabelValue(page, "Medical Council Reg. No.", data.consultantRegistrationNo, y, font, fontBold);
  if (data.consultantYearsExperience) y = drawLabelValue(page, "Years of Experience", String(data.consultantYearsExperience), y, font, fontBold);
  if (data.consultantAffiliation) y = drawLabelValue(page, "Affiliated Institution", data.consultantAffiliation, y, font, fontBold);
  y -= 8;

  // ── Clinical sections ─────────────────────────────────────────────────────────
  if (data.clinicalHistory || isCaseFileAdvisory) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, isCaseFileAdvisory ? "CLINICAL DETAILS" : "CLINICAL HISTORY", y, fontBold);
    if (isCaseFileAdvisory) {
      page.drawText("(Provided by Seeker Hospital)", { x: MARGIN + 10, y, size: 7.5, font: fontItalic, color: GREY });
      y -= 11;
    }
    y = drawMultilineText(
      page,
      data.clinicalHistory || (isCaseFileAdvisory ? "Not provided in the Seeker Hospital booking." : ""),
      y,
      font,
    );
    y -= 4;
  }

  if (data.examination) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, "EXAMINATIONS", y, fontBold);
    y = drawMultilineText(page, data.examination, y, font);
    y -= 4;
  }

  if (data.investigations) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, "INVESTIGATIONS", y, fontBold);
    y = drawMultilineText(page, data.investigations, y, font);
    y -= 4;
  }

  if (data.prescriptionTrail?.length) {
    [page, y] = needsNewPage(doc, pages, page, y, 55);
    y = drawSectionTitle(page, "COMPLETE CLINICAL ADVISORY TRAIL", y, fontBold);
    y -= 2;

    for (const entry of data.prescriptionTrail) {
      [page, y] = needsNewPage(doc, pages, page, y, 80);
      const entryDate = entry.approvedAt.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      });
      page.drawText(sanitizeOneLine(entry.label), { x: MARGIN + 10, y, size: 10, font: fontBold, color: RED });
      page.drawText(sanitizeOneLine(entryDate), { x: MARGIN + 10, y: y - 13, size: 7.5, font, color: GREY });
      y -= 31;

      const fields = [
        ["Diagnosis", entry.diagnosis],
        ["Physician Notes", entry.physicianNotes],
        ["Suggested Treatment Plan", entry.treatmentPlan],
        ["Advice", entry.advice],
        ["Follow-up", entry.followUp],
      ] as const;
      for (const [label, value] of fields) {
        if (!value) continue;
        [page, y] = drawPaginatedTrailField(doc, pages, page, y, label, value, font, fontBold);
      }
      y -= 7;
      drawHLine(page, y);
      y -= 16;
    }
  } else if (data.diagnosis || isCaseFileAdvisory) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, isCaseFileAdvisory ? "PROVISIONAL DIAGNOSIS" : "DIAGNOSIS", y, fontBold);
    if (isCaseFileAdvisory) {
      page.drawText("(Provided by Seeker Hospital)", { x: MARGIN + 10, y, size: 7.5, font: fontItalic, color: GREY });
      y -= 11;
    }
    y = drawMultilineText(
      page,
      data.diagnosis || (isCaseFileAdvisory ? "Not provided in the Seeker Hospital booking." : ""),
      y,
      font,
    );
    y -= 4;
  }

  if (!data.prescriptionTrail?.length && data.physicianNotes) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, "PHYSICIAN NOTES", y, fontBold);
    y = drawMultilineText(page, data.physicianNotes, y, font);
    y -= 4;
  }

  if (!data.prescriptionTrail?.length && data.treatmentPlan) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, "SUGGESTED TREATMENT PLAN", y, fontBold);
    y = drawMultilineText(page, data.treatmentPlan, y, font);
    y -= 4;
  }

  if (!data.prescriptionTrail?.length && data.advice) {
    [page, y] = needsNewPage(doc, pages, page, y, 50);
    y = drawSectionTitle(page, isCaseFileAdvisory ? "CLINICAL ADVISORY" : "ADVICE", y, fontBold);
    y = drawMultilineText(page, data.advice, y, font);
    y -= 4;
  }

  if (!data.prescriptionTrail?.length && data.followUp) {
    [page, y] = needsNewPage(doc, pages, page, y, 30);
    page.drawText("Follow-up: ", { x: MARGIN + 10, y, size: 9, font: fontBold, color: RED });
    const followLines = wrapText(data.followUp, font, 9, CONTENT_W - 75);
    for (let i = 0; i < followLines.length; i++) {
      page.drawText(followLines[i], { x: MARGIN + 65, y: y - i * 13, size: 9, font, color: DARK });
    }
    y -= Math.max(1, followLines.length) * 13 + 5;
  }

  // ── Legal disclaimer ──────────────────────────────────────────────────────────
  [page, y] = needsNewPage(doc, pages, page, y, 60);
  y -= 6;
  const legalText = "This document is a specialist clinical opinion based on information provided digitally and available records. It is advisory only and is not a prescription or treatment order. Treating hospital physicians retain responsibility for prescribing and treatment decisions. It does not replace emergency care where indicated; seek immediate medical attention if the condition worsens.";
  const legalLines = wrapText(legalText, fontItalic, 7.5, CONTENT_W - 20);
  const legalH = legalLines.length * 11 + 24;
  page.drawRectangle({ x: MARGIN, y: y - legalH, width: CONTENT_W, height: legalH, color: rgb(0.97, 0.97, 0.97) });
  page.drawText("Legal & Consent Declaration", { x: MARGIN + 10, y: y - 12, size: 8.5, font: fontBold, color: GREY });
  let ly = y - 24;
  for (const line of legalLines) {
    page.drawText(line, { x: MARGIN + 10, y: ly, size: 7.5, font: fontItalic, color: GREY });
    ly -= 11;
  }
  y -= legalH + 20;

  // ── CONFIRMED & SIGNED seal (at end, above signature) ─────────────────────────
  [page, y] = needsNewPage(doc, pages, page, y, 70);
  const SEAL_H = 50;
  page.drawRectangle({ x: MARGIN, y: y - SEAL_H, width: CONTENT_W, height: SEAL_H, color: GREEN_BG });
  page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + CONTENT_W, y }, thickness: 1.5, color: GREEN });
  page.drawText(isReview ? `CLINICAL ADVISORY REVIEW #${data.reviewNumber} SIGNED` : "CONFIRMED & SIGNED", { x: MARGIN + 12, y: y - 14, size: 11, font: fontBold, color: GREEN });
  page.drawText(isReview ? `Consultant signed this Clinical Advisory review on:` : "Consultant confirmed this Clinical Advisory on:", { x: MARGIN + 12, y: y - 28, size: 8, font, color: GREY });
  page.drawText(approvalDateStr, { x: MARGIN + 12, y: y - 40, size: 9, font: fontBold, color: DARK });
  y -= SEAL_H + 18;

  // ── Signature block ───────────────────────────────────────────────────────────
  [page, y] = needsNewPage(doc, pages, page, y, 80);
  drawHLine(page, y);
  y -= 12;

  const sigX = PAGE_W - MARGIN - 160;

  if (data.consultantSignatureUrl) {
    try {
      let sigBytes: Uint8Array | null = null;
      let sigMime = "image/png";

      if (data.consultantSignatureUrl.startsWith("data:")) {
        // Legacy base64 data URL stored in DB
        const match = data.consultantSignatureUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          sigMime = match[1];
          sigBytes = Uint8Array.from(Buffer.from(match[2], "base64"));
        }
      } else if (data.consultantSignatureUrl.startsWith("https://")) {
        // Supabase or other cloud URL
        const resp = await fetch(data.consultantSignatureUrl);
        if (resp.ok) {
          sigBytes = new Uint8Array(await resp.arrayBuffer());
          sigMime = resp.headers.get("content-type") || "image/png";
        }
      } else if (data.consultantSignatureUrl.startsWith("/")) {
        // Legacy local file path
        const sigPath = path.join(process.cwd(), data.consultantSignatureUrl);
        if (fs.existsSync(sigPath)) sigBytes = fs.readFileSync(sigPath);
      }

      if (sigBytes) {
        const sigImg = sigMime.includes("jpeg") || sigMime.includes("jpg")
          ? await doc.embedJpg(sigBytes)
          : await doc.embedPng(sigBytes);
        page.drawImage(sigImg, { x: sigX, y: y - 36, width: 120, height: 36 });
        y -= 40;
      }
    } catch (err) {
      console.error("[ConsultationSummaryPDF] Failed to embed consultant signature:", err);
    }
  }

  page.drawText(sanitizeOneLine(consultantDisplayName), { x: sigX, y, size: 10, font: fontBold, color: DARK });
  y -= 14;
  if (data.consultantQualification || data.consultantSpecialization) {
    const cred = [data.consultantQualification, data.consultantSpecialization].filter(Boolean).join(" | ");
    page.drawText(sanitizeOneLine(cred), { x: sigX, y, size: 8, font, color: GREY });
    y -= 12;
  }
  if (data.consultantRegistrationNo) {
    page.drawText(sanitizeOneLine(`Reg. No.: ${data.consultantRegistrationNo}`), { x: sigX, y, size: 8, font, color: GREY });
    y -= 12;
  }
  page.drawText(`Confirmed: ${approvalDateStr}`, { x: sigX, y, size: 8, font, color: GREEN });

  // ── Page footers ──────────────────────────────────────────────────────────────
  const total = pages.length;
  for (let i = 0; i < total; i++) {
    const p = pages[i];
    p.drawLine({ start: { x: MARGIN, y: 38 }, end: { x: PAGE_W - MARGIN, y: 38 }, thickness: 0.5, color: RED });
    p.drawText("Perfusion Health Pvt Ltd | Digital Clinical Advisory Platform", { x: MARGIN, y: 26, size: 7, font, color: LIGHT_GREY });
    const pageNumText = `Page ${i + 1} of ${total}`;
    const pw = font.widthOfTextAtSize(pageNumText, 7);
    p.drawText(pageNumText, { x: PAGE_W - MARGIN - pw, y: 26, size: 7, font, color: LIGHT_GREY });
    p.drawText("This is a digitally confirmed Clinical Advisory. Scan QR on page 1 to verify.", { x: MARGIN, y: 16, size: 7, font: fontItalic, color: LIGHT_GREY });
    p.drawText(sanitizeOneLine(`Verification: ${verificationUrl}`), { x: MARGIN, y: 6, size: 6.5, font, color: LIGHT_GREY });
  }

  const pdfBytes = await doc.save();
  const fileName = isReview
    ? data.prescriptionTrail?.length
      ? `complete-clinical-advisory-trail-${data.bookingId}-r${data.reviewNumber}-${Date.now()}.pdf`
      : `review-summary-${data.bookingId}-r${data.reviewNumber}-${Date.now()}.pdf`
    : `consultation-summary-${data.bookingId}-${Date.now()}.pdf`;
  const buffer = Buffer.from(pdfBytes);

  if (options.storage === "private-case-file") {
    const objectPath = await uploadPrivateCaseFile(buffer, fileName, "application/pdf");
    return objectPath;
  }

  const publicUrl = await supabaseUpload(buffer, fileName, "prescriptions", "application/pdf");
  console.log(`[ConsultationSummaryPDF] Uploaded to Supabase: ${publicUrl}`);
  return publicUrl;
}
