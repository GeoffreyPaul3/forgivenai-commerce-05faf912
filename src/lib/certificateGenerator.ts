import logoSrc from "@/assets/forgiven.png";

export interface CertificateData {
  recipientName: string;
  tierLabel?: string;
  levelLabel?: string;
  commissionRate?: string;
  issuedAt?: Date | string | null;
  certificateId?: string;
  readinessScore?: number;
  referralUrl?: string;
}

export const CERT_WIDTH_PX = 2108; // A4 landscape @ ~180 DPI (ratio 297:210)
export const CERT_HEIGHT_PX = 1490;
const A4_LANDSCAPE_PT_W = 841.89;
const A4_LANDSCAPE_PT_H = 595.28;

export function normalizeIssuedDate(issuedAt?: Date | string | null): Date {
  if (issuedAt instanceof Date && !Number.isNaN(issuedAt.getTime())) return issuedAt;
  if (typeof issuedAt === "string" && issuedAt.trim()) {
    const parsed = new Date(issuedAt);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function formatCertificateDateLong(issuedAt?: Date | string | null): string {
  const d = normalizeIssuedDate(issuedAt);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export function buildCertificateId(
  recipientName: string,
  issuedAt?: Date | string | null,
  explicitId?: string
): string {
  if (explicitId && explicitId.trim()) return explicitId.trim().toUpperCase();
  const d = normalizeIssuedDate(issuedAt);
  const year = d.getFullYear();
  const seed = `${recipientName.trim().toUpperCase()}|${year}-${d.getMonth() + 1}-${d.getDate()}`;
  let hash = 5381;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash * 33) ^ seed.charCodeAt(i)) >>> 0;
  }
  const code = hash.toString(36).toUpperCase().padStart(6, "0").slice(0, 6);
  return `FSC-SP-${year}-${code}`;
}

export function buildCertificateFilename(recipientName: string, ext: "pdf" | "png"): string {
  const slug = (recipientName || "Sales-Partner")
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `FSC-Official-Certificate-${slug || "Sales-Partner"}.${ext}`;
}

export function buildCertificateShareMessage(data: CertificateData): string {
  const name = data.recipientName?.trim() || "I";
  const tier = data.tierLabel || "Tier 1 Sales Agent";
  const certId = buildCertificateId(data.recipientName || "Sales Partner", data.issuedAt, data.certificateId);
  const intro =
    name === "I"
      ? `I am officially a Certified Forgiven Shopping Centre Sales Partner (${tier})!`
      : `${name} is officially a Certified Forgiven Shopping Centre Sales Partner (${tier})!`;
  return `${intro} 🎉✨\nVerified Credential: ${certId}\nShop quality fashion & lifestyle pieces with Forgiven Shopping Centre across Malawi.`;
}

export function buildSocialShareUrls(message: string, shareUrl: string) {
  const fullText = shareUrl ? `${message}\n${shareUrl}` : message;
  const encodedText = encodeURIComponent(fullText);
  const encodedUrl = encodeURIComponent(shareUrl || "https://www.forgivenshoppingcentre.com");
  const encodedMsgOnly = encodeURIComponent(message);

  return {
    whatsapp: `https://wa.me/?text=${encodedText}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedMsgOnly}`,
    x: `https://twitter.com/intent/tweet?text=${encodedMsgOnly}&url=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
  };
}

function pdfEscapeString(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * Wraps raw JPEG bytes into a standards-compliant A4 Landscape PDF 1.4 binary
 * with exact xref byte offsets and document metadata (zero external dependencies).
 */
export function buildPdfFromJpegBytes(
  jpegBytes: Uint8Array,
  imageWidthPx: number,
  imageHeightPx: number,
  metadata?: { title?: string; author?: string; subject?: string }
): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };

  // Object offsets (1-indexed)
  const offsets: number[] = [0];

  // Binary PDF 1.4 header (high bytes mark file as binary for transfer agents)
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // 1: Catalog
  offsets.push(offset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets.push(offset);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page (A4 Landscape)
  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 ${A4_LANDSCAPE_PT_W} ${A4_LANDSCAPE_PT_H}] /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject (DCTDecode JPEG)
  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidthPx} /Height ${imageHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // 5: Page Content Stream (draw image full-bleed across A4 landscape)
  const contentStream = `q\n${A4_LANDSCAPE_PT_W} 0 0 ${A4_LANDSCAPE_PT_H} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(offset);
  pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

  // 6: Document Info
  const title = pdfEscapeString(metadata?.title || "FSC Official Certificate");
  const author = pdfEscapeString(metadata?.author || "Forgiven Shopping Centre");
  const subject = pdfEscapeString(metadata?.subject || "Certified Sales Partner Credential");
  offsets.push(offset);
  pushStr(`6 0 obj\n<< /Title (${title}) /Author (${author}) /Subject (${subject}) /Creator (ForgivenAI Commerce OS) >>\nendobj\n`);

  const xrefOffset = offset;
  const totalObjects = offsets.length;
  pushStr(`xref\n0 ${totalObjects}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < totalObjects; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCornerFlourish(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number,
  goldColor: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);

  // Outer bracket
  ctx.strokeStyle = goldColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(0, 0);
  ctx.lineTo(74, 0);
  ctx.stroke();

  // Inner curved flourish
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(14, 52);
  ctx.lineTo(14, 14);
  ctx.lineTo(52, 14);
  ctx.stroke();

  // Corner diamond jewel
  ctx.fillStyle = goldColor;
  ctx.beginPath();
  ctx.moveTo(26, 26);
  ctx.lineTo(34, 18);
  ctx.lineTo(42, 26);
  ctx.lineTo(34, 34);
  ctx.closePath();
  ctx.fill();

  // Terminal dots
  ctx.beginPath();
  ctx.arc(82, 0, 3.5, 0, Math.PI * 2);
  ctx.arc(0, 82, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawOfficialSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.save();

  // Bottom ribbon tails
  ctx.fillStyle = "#7D115F";
  ctx.beginPath();
  ctx.moveTo(cx - 40, cy + radius * 0.45);
  ctx.lineTo(cx - 64, cy + radius + 54);
  ctx.lineTo(cx - 34, cy + radius + 34);
  ctx.lineTo(cx - 10, cy + radius + 58);
  ctx.lineTo(cx - 2, cy + radius * 0.45);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#A21D7F";
  ctx.beginPath();
  ctx.moveTo(cx + 2, cy + radius * 0.45);
  ctx.lineTo(cx + 10, cy + radius + 58);
  ctx.lineTo(cx + 34, cy + radius + 34);
  ctx.lineTo(cx + 64, cy + radius + 54);
  ctx.lineTo(cx + 40, cy + radius * 0.45);
  ctx.closePath();
  ctx.fill();

  // Rosette outer gold gear
  const goldGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  goldGrad.addColorStop(0, "#EED27B");
  goldGrad.addColorStop(0.45, "#C89B3C");
  goldGrad.addColorStop(1, "#946A1B");
  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  const spikes = 30;
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (i * Math.PI) / spikes;
    const r = i % 2 === 0 ? radius + 9 : radius - 3;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.shadowColor = "rgba(61, 7, 46, 0.25)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fill();
  ctx.shadowColor = "transparent";

  // Inner embossed gold circle
  ctx.strokeStyle = "#FFF7E0";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 14, 0, Math.PI * 2);
  ctx.stroke();

  // Deep brand plum disc
  const discGrad = ctx.createRadialGradient(cx, cy - 18, 6, cx, cy, radius - 22);
  discGrad.addColorStop(0, "#A21D7F");
  discGrad.addColorStop(1, "#4E073A");
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 21, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#E5C36A";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 29, 0, Math.PI * 2);
  ctx.stroke();

  // Star emblem
  ctx.fillStyle = "#F3DA8A";
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const r = i % 2 === 0 ? 15 : 6;
    const px = cx + Math.cos(angle) * r;
    const py = cy - 26 + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#FFF8E7";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 20px "Playfair Display", Georgia, serif';
  ctx.fillText("OFFICIAL", cx, cy + 5);
  ctx.fillStyle = "#F3DA8A";
  ctx.font = '700 13px "DM Sans", sans-serif';
  ctx.fillText("FSC CERTIFIED", cx, cy + 28);
  ctx.font = '600 11px "DM Sans", sans-serif';
  ctx.fillStyle = "rgba(255,248,231,0.85)";
  ctx.fillText("★  2026  ★", cx, cy + 47);

  ctx.restore();
}

function fitTextFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  initialSize: number,
  minSize: number,
  fontBuilder: (size: number) => string
): number {
  let size = initialSize;
  while (size > minSize) {
    ctx.font = fontBuilder(size);
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 4;
  }
  return minSize;
}

export async function renderCertificateCanvas(data: CertificateData): Promise<HTMLCanvasElement> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Fallback fonts will still render cleanly
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = CERT_WIDTH_PX;
  canvas.height = CERT_HEIGHT_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is unavailable.");

  const W = CERT_WIDTH_PX;
  const H = CERT_HEIGHT_PX;
  const recipient = (data.recipientName || "Certified Sales Partner").trim();
  const tier = data.tierLabel || "Tier 1 Sales Agent";
  const level = data.levelLabel || "L1";
  const commissionRate = data.commissionRate || "8% Commission";
  const issuedLong = formatCertificateDateLong(data.issuedAt);
  const certId = buildCertificateId(recipient, data.issuedAt, data.certificateId);

  // 1. Deep Velvet Plum Outer Background
  const outerGrad = ctx.createLinearGradient(0, 0, W, H);
  outerGrad.addColorStop(0, "#3A062C");
  outerGrad.addColorStop(0.5, "#6E0F55");
  outerGrad.addColorStop(1, "#3A062C");
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative gold diagonal sheen on outer matte
  ctx.save();
  ctx.globalAlpha = 0.08;
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, "transparent");
  sheen.addColorStop(0.42, "#E5C36A");
  sheen.addColorStop(0.5, "#FFF4CC");
  sheen.addColorStop(0.58, "#E5C36A");
  sheen.addColorStop(1, "transparent");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Outer gold trim frame
  ctx.strokeStyle = "#D4A843";
  ctx.lineWidth = 4;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // 2. Warm Ivory Parchment Inner Sheet
  const pad = 68;
  const innerX = pad;
  const innerY = pad;
  const innerW = W - pad * 2;
  const innerH = H - pad * 2;

  const paperGrad = ctx.createRadialGradient(W / 2, H / 2 - 40, 120, W / 2, H / 2, innerW * 0.65);
  paperGrad.addColorStop(0, "#FFFFFF");
  paperGrad.addColorStop(0.7, "#FCF8F2");
  paperGrad.addColorStop(1, "#F3EAE0");
  ctx.fillStyle = paperGrad;
  drawRoundedRect(ctx, innerX, innerY, innerW, innerH, 10);
  ctx.fill();

  // Inner subtle security watermark diamond grid
  ctx.save();
  drawRoundedRect(ctx, innerX, innerY, innerW, innerH, 10);
  ctx.clip();
  ctx.strokeStyle = "rgba(162, 29, 127, 0.032)";
  ctx.lineWidth = 1.5;
  const step = 84;
  for (let gx = -H; gx < W + H; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx + H, H);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(gx + H, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  // Subtle corner radial plum wash
  const washL = ctx.createRadialGradient(innerX, innerY, 0, innerX, innerY, 520);
  washL.addColorStop(0, "rgba(162, 29, 127, 0.07)");
  washL.addColorStop(1, "transparent");
  ctx.fillStyle = washL;
  ctx.fillRect(innerX, innerY, 600, 500);

  const washR = ctx.createRadialGradient(innerX + innerW, innerY + innerH, 0, innerX + innerW, innerY + innerH, 520);
  washR.addColorStop(0, "rgba(200, 155, 60, 0.11)");
  washR.addColorStop(1, "transparent");
  ctx.fillStyle = washR;
  ctx.fillRect(innerX + innerW - 600, innerY + innerH - 500, 600, 500);
  ctx.restore();

  // Double gold frame inside parchment
  ctx.strokeStyle = "#C89B3C";
  ctx.lineWidth = 5;
  ctx.strokeRect(innerX + 26, innerY + 26, innerW - 52, innerH - 52);

  ctx.strokeStyle = "rgba(162, 29, 127, 0.45)";
  ctx.lineWidth = 1.8;
  ctx.strokeRect(innerX + 42, innerY + 42, innerW - 84, innerH - 84);

  // Corner flourishes
  drawCornerFlourish(ctx, innerX + 54, innerY + 54, 1, 1, "#C89B3C");
  drawCornerFlourish(ctx, innerX + innerW - 54, innerY + 54, -1, 1, "#C89B3C");
  drawCornerFlourish(ctx, innerX + 54, innerY + innerH - 54, 1, -1, "#C89B3C");
  drawCornerFlourish(ctx, innerX + innerW - 54, innerY + innerH - 54, -1, -1, "#C89B3C");

  // Top center accent bar inside parchment
  const accentBarGrad = ctx.createLinearGradient(W / 2 - 220, 0, W / 2 + 220, 0);
  accentBarGrad.addColorStop(0, "transparent");
  accentBarGrad.addColorStop(0.25, "#C89B3C");
  accentBarGrad.addColorStop(0.5, "#A21D7F");
  accentBarGrad.addColorStop(0.75, "#C89B3C");
  accentBarGrad.addColorStop(1, "transparent");
  ctx.fillStyle = accentBarGrad;
  ctx.fillRect(W / 2 - 220, innerY + 26, 440, 8);

  // 3. Brand Header + Official FSC Logo
  let headerY = innerY + 115;
  try {
    const logoImg = await loadImage(logoSrc);
    const targetH = 122;
    const ratio = logoImg.width > 0 && logoImg.height > 0 ? logoImg.width / logoImg.height : 1;
    const targetW = Math.min(280, targetH * ratio);
    ctx.drawImage(logoImg, W / 2 - targetW / 2, innerY + 78, targetW, targetH);
    headerY = innerY + 232;
  } catch {
    headerY = innerY + 150;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#5C0C47";
  ctx.font = '700 25px "DM Sans", sans-serif';
  ctx.fillText("FORGIVEN SHOPPING CENTRE", W / 2, headerY);

  ctx.fillStyle = "#8C6F7F";
  ctx.font = '600 15px "DM Sans", sans-serif';
  ctx.fillText("OFFICIAL SALES PARTNER NETWORK  •  MALAWI", W / 2, headerY + 32);

  // 4. Ribbon Pill: OFFICIAL CERTIFICATE
  const ribbonY = headerY + 86;
  const ribbonW = 360;
  const ribbonH = 44;
  const ribbonGrad = ctx.createLinearGradient(W / 2 - ribbonW / 2, ribbonY, W / 2 + ribbonW / 2, ribbonY);
  ribbonGrad.addColorStop(0, "#6E0F55");
  ribbonGrad.addColorStop(0.5, "#A21D7F");
  ribbonGrad.addColorStop(1, "#6E0F55");
  ctx.fillStyle = ribbonGrad;
  drawRoundedRect(ctx, W / 2 - ribbonW / 2, ribbonY - ribbonH / 2, ribbonW, ribbonH, 22);
  ctx.fill();

  ctx.strokeStyle = "#E5C36A";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - ribbonW / 2, ribbonY - ribbonH / 2, ribbonW, ribbonH, 22);
  ctx.stroke();

  ctx.fillStyle = "#FFF8E7";
  ctx.font = '700 16px "DM Sans", sans-serif';
  ctx.fillText("★   OFFICIAL CERTIFICATE   ★", W / 2, ribbonY + 1);

  // 5. Title
  const titleY = ribbonY + 96;
  ctx.fillStyle = "#2A0B21";
  ctx.font = '700 84px "Playfair Display", Georgia, serif';
  ctx.fillText("Certificate of Certification", W / 2, titleY);

  // 6. Intro Phrase
  ctx.fillStyle = "#7D6271";
  ctx.font = '600 19px "DM Sans", sans-serif';
  ctx.fillText("THIS PROUDLY CERTIFIES THAT", W / 2, titleY + 88);

  // 7. Recipient Name (auto-fit so long names stay gorgeous)
  const nameFontSize = fitTextFontSize(
    ctx,
    recipient,
    innerW - 360,
    98,
    46,
    (sz) => `italic 700 ${sz}px "Playfair Display", Georgia, serif`
  );
  const nameGrad = ctx.createLinearGradient(W / 2 - 420, titleY + 150, W / 2 + 420, titleY + 210);
  nameGrad.addColorStop(0, "#5C0C47");
  nameGrad.addColorStop(0.5, "#A21D7F");
  nameGrad.addColorStop(1, "#5C0C47");
  ctx.fillStyle = nameGrad;
  ctx.font = `italic 700 ${nameFontSize}px "Playfair Display", Georgia, serif`;
  ctx.fillText(recipient, W / 2, titleY + 186);

  // Gold foil flourish underline under recipient name
  const lineY = titleY + 246;
  const lineGrad = ctx.createLinearGradient(W / 2 - 460, lineY, W / 2 + 460, lineY);
  lineGrad.addColorStop(0, "transparent");
  lineGrad.addColorStop(0.2, "#C89B3C");
  lineGrad.addColorStop(0.5, "#E8C970");
  lineGrad.addColorStop(0.8, "#C89B3C");
  lineGrad.addColorStop(1, "transparent");
  ctx.fillStyle = lineGrad;
  ctx.fillRect(W / 2 - 460, lineY, 920, 4);

  // Center diamond ornament on line
  ctx.fillStyle = "#C89B3C";
  ctx.beginPath();
  ctx.moveTo(W / 2, lineY - 9);
  ctx.lineTo(W / 2 + 11, lineY + 2);
  ctx.lineTo(W / 2, lineY + 13);
  ctx.lineTo(W / 2 - 11, lineY + 2);
  ctx.closePath();
  ctx.fill();

  // 8. Accreditation Citation
  const citeY = lineY + 58;
  ctx.fillStyle = "#4A3142";
  ctx.font = '400 24px "DM Sans", sans-serif';
  ctx.fillText(
    "has successfully completed the Forgiven Shopping Centre Sales Academy, passed the Final",
    W / 2,
    citeY
  );
  ctx.fillText(
    "Assessment, and is officially accredited as a Certified FSC Sales Partner holding the rank of",
    W / 2,
    citeY + 38
  );

  // Rank highlight
  const rankY = citeY + 98;
  ctx.fillStyle = "#2A0B21";
  ctx.font = '700 40px "Playfair Display", Georgia, serif';
  ctx.fillText(`${tier}  •  Level ${level}`, W / 2, rankY);

  // 9. Credential Metadata Strip (3 balanced cards)
  const stripY = rankY + 62;
  const stripW = 1280;
  const stripH = 108;
  const stripX = W / 2 - stripW / 2;

  ctx.fillStyle = "rgba(162, 29, 127, 0.045)";
  drawRoundedRect(ctx, stripX, stripY, stripW, stripH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(200, 155, 60, 0.55)";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, stripX, stripY, stripW, stripH, 16);
  ctx.stroke();

  const cols = [
    { label: "STARTING RATE", value: commissionRate },
    { label: "DATE ISSUED", value: issuedLong },
    { label: "CERTIFICATE ID", value: certId },
  ];
  cols.forEach((col, i) => {
    const colCenterX = stripX + (stripW / 3) * i + stripW / 6;
    if (i > 0) {
      const divX = stripX + (stripW / 3) * i;
      ctx.strokeStyle = "rgba(200, 155, 60, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(divX, stripY + 22);
      ctx.lineTo(divX, stripY + stripH - 22);
      ctx.stroke();
    }
    ctx.fillStyle = "#8C6F7F";
    ctx.font = '700 14px "DM Sans", sans-serif';
    ctx.fillText(col.label, colCenterX, stripY + 34);

    ctx.fillStyle = i === 0 ? "#A21D7F" : "#2A0B21";
    ctx.font = '700 26px "Playfair Display", Georgia, serif';
    ctx.fillText(col.value, colCenterX, stripY + 72);
  });

  // 10. Signature Row + Gold Seal
  const sigBaseY = innerY + innerH - 134;
  const leftSigX = innerX + 350;
  const rightSigX = innerX + innerW - 350;

  // Left signature
  ctx.fillStyle = "#4A0938";
  ctx.font = '400 50px "Playball", "Playfair Display", cursive';
  ctx.fillText("Forgiven SC", leftSigX, sigBaseY - 34);

  ctx.strokeStyle = "#C89B3C";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(leftSigX - 180, sigBaseY);
  ctx.lineTo(leftSigX + 180, sigBaseY);
  ctx.stroke();

  ctx.fillStyle = "#2A0B21";
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.fillText("Managing Director", leftSigX, sigBaseY + 28);
  ctx.fillStyle = "#8C6F7F";
  ctx.font = '500 14px "DM Sans", sans-serif';
  ctx.fillText("Forgiven Shopping Centre", leftSigX, sigBaseY + 52);

  // Right verification signature
  ctx.fillStyle = "#4A0938";
  ctx.font = '400 44px "Playball", "Playfair Display", cursive';
  ctx.fillText(
    data.readinessScore ? `Score ${data.readinessScore}%` : "Verified",
    rightSigX,
    sigBaseY - 34
  );

  ctx.strokeStyle = "#C89B3C";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rightSigX - 180, sigBaseY);
  ctx.lineTo(rightSigX + 180, sigBaseY);
  ctx.stroke();

  ctx.fillStyle = "#2A0B21";
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.fillText("FSC Sales Academy", rightSigX, sigBaseY + 28);
  ctx.fillStyle = "#8C6F7F";
  ctx.font = '500 14px "DM Sans", sans-serif';
  ctx.fillText("forgivenshoppingcentre.com", rightSigX, sigBaseY + 52);

  // Center Official Gold Seal
  drawOfficialSeal(ctx, W / 2, sigBaseY - 12, 86);

  return canvas;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] || "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadCertificatePdf(data: CertificateData): Promise<string> {
  const canvas = await renderCertificateCanvas(data);
  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.95);
  const jpegBytes = dataUrlToBytes(jpegDataUrl);
  const certId = buildCertificateId(data.recipientName || "Sales Partner", data.issuedAt, data.certificateId);
  const pdfBytes = buildPdfFromJpegBytes(jpegBytes, canvas.width, canvas.height, {
    title: `FSC Official Certificate - ${data.recipientName || "Sales Partner"}`,
    author: "Forgiven Shopping Centre",
    subject: `${data.tierLabel || "Tier 1 Sales Agent"} (${certId})`,
  });
  const filename = buildCertificateFilename(data.recipientName || "Sales Partner", "pdf");
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" });
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadCertificatePng(data: CertificateData): Promise<string> {
  const canvas = await renderCertificateCanvas(data);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not export certificate PNG."))),
      "image/png"
    );
  });
  const filename = buildCertificateFilename(data.recipientName || "Sales Partner", "png");
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function createCertificatePngFile(data: CertificateData): Promise<File> {
  const canvas = await renderCertificateCanvas(data);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not export certificate PNG."))),
      "image/png"
    );
  });
  const filename = buildCertificateFilename(data.recipientName || "Sales Partner", "png");
  return new File([blob], filename, { type: "image/png" });
}
