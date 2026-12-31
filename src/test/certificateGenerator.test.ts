import { describe, it, expect } from "vitest";
import {
  buildCertificateFilename,
  buildCertificateId,
  buildCertificateShareMessage,
  buildPdfFromJpegBytes,
  buildSocialShareUrls,
  CERT_HEIGHT_PX,
  CERT_WIDTH_PX,
  formatCertificateDateLong,
} from "@/lib/certificateGenerator";

describe("Official FSC Certificate Generator", () => {
  it("generates deterministic Certificate IDs and clean download filenames", () => {
    const id1 = buildCertificateId("Mary Banda", "2026-12-31T12:00:00Z");
    const id2 = buildCertificateId("mary banda", "2026-12-31T18:00:00Z");
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^FSC-SP-2026-[A-Z0-9]{6}$/);

    expect(buildCertificateId("Mary Banda", "2026-12-31", "FSC-CUSTOM-99")).toBe("FSC-CUSTOM-99");
    expect(buildCertificateFilename("Mary Banda!", "pdf")).toBe("FSC-Official-Certificate-Mary-Banda.pdf");
    expect(buildCertificateFilename("", "png")).toBe("FSC-Official-Certificate-Sales-Partner.png");
    expect(formatCertificateDateLong("2026-12-31T12:00:00Z")).toContain("2026");
  });

  it("builds valid A4 Landscape PDF 1.4 binary with exact xref byte offsets", () => {
    // Minimal synthetic JPEG SOI..EOI bytes to verify PDF wrapping cleanly
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdfBytes = buildPdfFromJpegBytes(fakeJpeg, CERT_WIDTH_PX, CERT_HEIGHT_PX, {
      title: "FSC Official Certificate - Mary Banda",
      author: "Forgiven Shopping Centre",
      subject: "Tier 1 Sales Agent",
    });

    const text = new TextDecoder("latin1").decode(pdfBytes);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/MediaBox [0 0 841.89 595.28]");
    expect(text).toContain(`/Width ${CERT_WIDTH_PX}`);
    expect(text).toContain(`/Height ${CERT_HEIGHT_PX}`);
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain(`/Length ${fakeJpeg.length}`);
    expect(text).toContain("/Title (FSC Official Certificate - Mary Banda)");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // Verify startxref points directly to the "xref" keyword byte offset
    const startxrefMatch = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(startxrefMatch).not.toBeNull();
    const xrefPos = Number(startxrefMatch![1]);
    expect(text.slice(xrefPos, xrefPos + 4)).toBe("xref");
  });

  it("creates properly encoded social share links and branded caption", () => {
    const data = {
      recipientName: "Mary Banda",
      tierLabel: "Tier 1 Sales Agent",
      issuedAt: "2026-12-31T12:00:00Z",
    };
    const msg = buildCertificateShareMessage(data);
    expect(msg).toContain("Mary Banda");
    expect(msg).toContain("Tier 1 Sales Agent");
    expect(msg).toContain("FSC-SP-2026-");

    const links = buildSocialShareUrls(msg, "https://forgivensc.com/shop");
    expect(links.whatsapp).toContain("https://wa.me/?text=");
    expect(links.facebook).toContain("https://www.facebook.com/sharer/sharer.php?u=");
    expect(links.x).toContain("https://twitter.com/intent/tweet?text=");
    expect(links.linkedin).toContain("https://www.linkedin.com/sharing/share-offsite/?url=");
  });
});
