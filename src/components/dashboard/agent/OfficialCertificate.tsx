import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Download,
  Share2,
  Loader2,
  Maximize2,
  Image as ImageIcon,
  Copy,
  Check,
  Award,
  MessageCircle,
  ExternalLink,
  Smartphone,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import logoSrc from "@/assets/forgiven.png";
import {
  CertificateData,
  buildCertificateId,
  buildCertificateShareMessage,
  buildSocialShareUrls,
  createCertificatePngFile,
  downloadCertificatePdf,
  downloadCertificatePng,
  formatCertificateDateLong,
} from "@/lib/certificateGenerator";

/** Visual branded certificate matching the exported PDF layout 1:1. */
function CertificateArtwork({
  data,
  compact = false,
}: {
  data: CertificateData;
  compact?: boolean;
}) {
  const recipient = (data.recipientName || "Certified Sales Partner").trim();
  const tier = data.tierLabel || "Tier 1 Sales Agent";
  const level = data.levelLabel || "L1";
  const commissionRate = data.commissionRate || "8% Commission";
  const issuedLong = formatCertificateDateLong(data.issuedAt);
  const certId = buildCertificateId(recipient, data.issuedAt, data.certificateId);

  return (
    <div
      className="relative w-full aspect-[297/210] rounded-2xl overflow-hidden shadow-xl select-none"
      style={{
        background: "linear-gradient(135deg, #3A062C 0%, #6E0F55 50%, #3A062C 100%)",
        padding: compact ? "3.2%" : "3.6%",
      }}
    >
      {/* Subtle outer gold hairline */}
      <div
        className="pointer-events-none absolute inset-[1.5%] border border-[#D4A843]/80 rounded-xl"
      />

      {/* Warm Ivory Parchment sheet */}
      <div
        className="relative w-full h-full rounded-lg overflow-hidden flex flex-col justify-between items-center text-center"
        style={{
          background:
            "radial-gradient(ellipse at center, #FFFFFF 0%, #FCF8F2 68%, #F3EAE0 100%)",
          padding: compact ? "4% 5%" : "4.5% 6%",
        }}
      >
        {/* Inner double border */}
        <div className="pointer-events-none absolute inset-[2%] border-2 border-[#C89B3C]" />
        <div className="pointer-events-none absolute inset-[3.4%] border border-[#A21D7F]/40" />

        {/* Corner gold ornaments */}
        <div className="pointer-events-none absolute top-[4.6%] left-[4.2%] w-4 h-4 border-t-2 border-l-2 border-[#C89B3C]" />
        <div className="pointer-events-none absolute top-[4.6%] right-[4.2%] w-4 h-4 border-t-2 border-r-2 border-[#C89B3C]" />
        <div className="pointer-events-none absolute bottom-[4.6%] left-[4.2%] w-4 h-4 border-b-2 border-l-2 border-[#C89B3C]" />
        <div className="pointer-events-none absolute bottom-[4.6%] right-[4.2%] w-4 h-4 border-b-2 border-r-2 border-[#C89B3C]" />

        {/* Top Header */}
        <div className="relative z-10 flex flex-col items-center">
          <img
            src={logoSrc}
            alt="Forgiven Shopping Centre"
            className={compact ? "h-6 sm:h-7 w-auto object-contain" : "h-10 sm:h-12 w-auto object-contain"}
          />
          <p
            className={`font-body font-bold tracking-[0.22em] text-[#5C0C47] uppercase ${
              compact ? "text-[6px] sm:text-[7px] mt-0.5" : "text-[9px] sm:text-[11px] mt-1"
            }`}
          >
            Forgiven Shopping Centre
          </p>
          <span
            className={`inline-flex items-center gap-1 rounded-full border border-[#E5C36A] font-body font-bold tracking-[0.16em] text-[#FFF8E7] uppercase ${
              compact
                ? "mt-1 px-2 py-0.5 text-[5.5px] sm:text-[6px]"
                : "mt-2 px-3.5 py-1 text-[8px] sm:text-[9px]"
            }`}
            style={{ background: "linear-gradient(90deg, #6E0F55 0%, #A21D7F 50%, #6E0F55 100%)" }}
          >
            ★ Official Certificate ★
          </span>
        </div>

        {/* Center Recipient & Title */}
        <div className="relative z-10 flex flex-col items-center w-full px-2">
          <h4
            className={`font-heading font-bold text-[#2A0B21] leading-tight ${
              compact ? "text-xs sm:text-sm" : "text-xl sm:text-3xl"
            }`}
          >
            Certificate of Certification
          </h4>
          <p
            className={`font-body font-semibold tracking-[0.18em] text-[#7D6271] uppercase ${
              compact ? "text-[5px] sm:text-[6px] mt-0.5" : "text-[8px] sm:text-[10px] mt-1.5"
            }`}
          >
            This proudly certifies that
          </p>
          <p
            className={`font-heading italic font-bold text-[#A21D7F] leading-tight truncate max-w-full ${
              compact ? "text-sm sm:text-base mt-0.5" : "text-2xl sm:text-4xl mt-1"
            }`}
          >
            {recipient}
          </p>
          <div
            className={`w-3/5 rounded-full ${compact ? "h-[1.5px] my-1" : "h-[2px] my-2"}`}
            style={{
              background:
                "linear-gradient(90deg, transparent 0%, #C89B3C 30%, #E8C970 50%, #C89B3C 70%, transparent 100%)",
            }}
          />
          <p
            className={`font-body text-[#4A3142] max-w-[85%] leading-snug ${
              compact ? "text-[5.5px] sm:text-[6.5px]" : "text-[9px] sm:text-[11px]"
            }`}
          >
            has completed the FSC Sales Academy and is officially accredited as
          </p>
          <p
            className={`font-heading font-bold text-[#2A0B21] ${
              compact ? "text-[8px] sm:text-[10px] mt-0.5" : "text-sm sm:text-lg mt-1"
            }`}
          >
            {tier} • Level {level}
          </p>
        </div>

        {/* Metadata Bar */}
        <div
          className={`relative z-10 w-[86%] grid grid-cols-3 border border-[#C89B3C]/60 rounded-lg bg-[#A21D7F]/[0.04] divide-x divide-[#C89B3C]/40 ${
            compact ? "py-1" : "py-2"
          }`}
        >
          <div className="px-1">
            <p className={`font-body font-bold uppercase text-[#8C6F7F] tracking-wider ${compact ? "text-[4.5px]" : "text-[7px] sm:text-[8px]"}`}>
              Starting Rate
            </p>
            <p className={`font-heading font-bold text-[#A21D7F] truncate ${compact ? "text-[6.5px] sm:text-[7.5px]" : "text-[10px] sm:text-xs"}`}>
              {commissionRate}
            </p>
          </div>
          <div className="px-1">
            <p className={`font-body font-bold uppercase text-[#8C6F7F] tracking-wider ${compact ? "text-[4.5px]" : "text-[7px] sm:text-[8px]"}`}>
              Issued
            </p>
            <p className={`font-heading font-bold text-[#2A0B21] truncate ${compact ? "text-[6.5px] sm:text-[7.5px]" : "text-[10px] sm:text-xs"}`}>
              {issuedLong}
            </p>
          </div>
          <div className="px-1">
            <p className={`font-body font-bold uppercase text-[#8C6F7F] tracking-wider ${compact ? "text-[4.5px]" : "text-[7px] sm:text-[8px]"}`}>
              Certificate ID
            </p>
            <p className={`font-heading font-bold text-[#2A0B21] truncate ${compact ? "text-[6px] sm:text-[7px]" : "text-[10px] sm:text-xs"}`}>
              {certId}
            </p>
          </div>
        </div>

        {/* Bottom Signature & Seal Row */}
        <div className="relative z-10 w-[86%] flex items-end justify-between gap-2">
          <div className="flex-1 text-center">
            <p
              className={`text-[#4A0938] leading-none ${compact ? "text-[10px] sm:text-xs" : "text-lg sm:text-2xl"}`}
              style={{ fontFamily: "'Playball', 'Playfair Display', cursive" }}
            >
              Forgiven SC
            </p>
            <div className="h-px bg-[#C89B3C] mt-0.5 mb-0.5" />
            <p className={`font-body font-bold text-[#2A0B21] ${compact ? "text-[4.5px]" : "text-[8px]"}`}>
              Managing Director
            </p>
          </div>

          <div
            className={`shrink-0 rounded-full flex flex-col items-center justify-center border-2 border-[#EED27B] shadow-md ${
              compact ? "w-8 h-8 sm:w-9 sm:h-9" : "w-14 h-14 sm:w-16 sm:h-16"
            }`}
            style={{ background: "radial-gradient(circle at 35% 30%, #A21D7F, #4E073A)" }}
          >
            <Award className={compact ? "w-3 h-3 text-[#F3DA8A]" : "w-5 h-5 text-[#F3DA8A]"} />
            <span className={`font-body font-black text-[#FFF8E7] uppercase tracking-wider leading-none ${compact ? "text-[3.5px]" : "text-[5.5px]"}`}>
              Certified
            </span>
          </div>

          <div className="flex-1 text-center">
            <p
              className={`text-[#4A0938] leading-none ${compact ? "text-[10px] sm:text-xs" : "text-lg sm:text-2xl"}`}
              style={{ fontFamily: "'Playball', 'Playfair Display', cursive" }}
            >
              {data.readinessScore ? `${data.readinessScore}%` : "Verified"}
            </p>
            <div className="h-px bg-[#C89B3C] mt-0.5 mb-0.5" />
            <p className={`font-body font-bold text-[#2A0B21] ${compact ? "text-[4.5px]" : "text-[8px]"}`}>
              FSC Sales Academy
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OfficialCertificateCard({
  data,
}: {
  data: CertificateData;
}) {
  const { toast } = useToast();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [sharingNative, setSharingNative] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const tier = data.tierLabel || "Tier 1 Sales Agent";
  const level = data.levelLabel || "L1";
  const commissionRate = data.commissionRate || "8% Commission";
  const issuedShort = formatCertificateDateLong(data.issuedAt);
  const certId = buildCertificateId(data.recipientName || "Sales Partner", data.issuedAt, data.certificateId);
  const shareUrl = data.referralUrl || "https://www.forgivenshoppingcentre.com";
  const shareMessage = buildCertificateShareMessage(data);
  const socialLinks = buildSocialShareUrls(shareMessage, shareUrl);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const filename = await downloadCertificatePdf(data);
      toast({
        title: "Certificate PDF Downloaded",
        description: `Saved ${filename} (A4 Landscape, ready to print or share).`,
      });
    } catch (err: any) {
      toast({
        title: "PDF Download Failed",
        description: err?.message || "Could not generate the certificate PDF.",
        variant: "destructive",
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    setDownloadingPng(true);
    try {
      const filename = await downloadCertificatePng(data);
      toast({
        title: "Certificate Image Saved",
        description: `Saved ${filename} — ready for Instagram, TikTok, or WhatsApp Status!`,
      });
    } catch (err: any) {
      toast({
        title: "Image Export Failed",
        description: err?.message || "Could not generate certificate image.",
        variant: "destructive",
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleNativeShare = async () => {
    setSharingNative(true);
    try {
      const file = await createCertificatePngFile(data);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `FSC Official Certificate — ${data.recipientName || "Sales Partner"}`,
          text: `${shareMessage}\n${shareUrl}`,
          files: [file],
        });
      } else if (navigator.share) {
        await navigator.share({
          title: `FSC Official Certificate — ${data.recipientName || "Sales Partner"}`,
          text: shareMessage,
          url: shareUrl,
        });
      } else {
        setShareOpen(true);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast({
          title: "Share unavailable on this device",
          description: "Use the social buttons or download PNG/PDF below.",
          variant: "destructive",
        });
      }
    } finally {
      setSharingNative(false);
    }
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(`${shareMessage}\n${shareUrl}`);
      setCopied(true);
      toast({ title: "Caption & link copied!", description: "Paste directly into any social platform." });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast({ title: "Could not copy", description: "Please copy manually.", variant: "destructive" });
    }
  };

  const openSocial = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <>
      <div className="p-6 sm:p-7 rounded-[2rem] bg-card border border-border shadow-sm flex flex-col items-center text-center space-y-5 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />

        <div className="relative z-10 w-full space-y-1">
          <div className="flex items-center justify-center gap-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">
              Official Certificate
            </p>
            <Badge variant="outline" className="text-[9px] font-mono border-gold/40 text-amber-700 bg-gold/10 px-1.5 py-0">
              {certId}
            </Badge>
          </div>
          <h3 className="text-2xl font-heading font-black">{tier}</h3>
          <p className="text-xs text-muted-foreground">Issued {issuedShort}</p>
        </div>

        {/* Clickable Live Branded Certificate Preview */}
        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="group relative z-10 w-full rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary/50 transition-transform hover:scale-[1.015]"
          title="Click to preview full-size certificate & share options"
        >
          <CertificateArtwork data={data} compact />
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/65 text-white text-[10px] font-semibold backdrop-blur-sm opacity-90 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="w-3 h-3" /> Preview
          </span>
        </button>

        {/* Credential Quick Stats */}
        <div className="relative z-10 w-full bg-muted/20 rounded-2xl p-4 border border-border/50">
          <div className="flex justify-between items-center mb-2.5">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Starting Rate
            </span>
            <span className="font-heading font-black text-lg text-primary">
              {commissionRate}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Current Level
            </span>
            <span className="font-heading font-black text-lg text-foreground">
              {level}
            </span>
          </div>
        </div>

        {/* Download PDF & Share Actions */}
        <div className="flex gap-3 w-full relative z-10">
          <Button
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="flex-1 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-bold shadow-md shadow-primary/20"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Download className="w-4 h-4 mr-2" />
            )}
            Download PDF
          </Button>
          <Button
            variant="outline"
            onClick={() => setShareOpen(true)}
            className="flex-1 rounded-xl text-primary border-primary/30 hover:bg-primary/5 font-bold"
          >
            <Share2 className="w-4 h-4 mr-2" /> Share
          </Button>
        </div>
      </div>

      {/* Full Preview & Social Sharing Dialog */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="w-[95vw] max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl p-5 sm:p-7">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="font-heading text-2xl font-black flex items-center gap-2">
              <Award className="w-6 h-6 text-primary" />
              Official FSC Certificate
            </DialogTitle>
            <DialogDescription className="font-body text-sm">
              Download your high-resolution A4 PDF for printing or PNG image for WhatsApp Status, Instagram, and LinkedIn.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 pt-2">
            {/* Full-Resolution Artwork Preview */}
            <CertificateArtwork data={data} />

            {/* Export Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Button
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
                className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-bold gap-2"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Download PDF (A4)
              </Button>
              <Button
                variant="outline"
                onClick={handleDownloadPng}
                disabled={downloadingPng}
                className="h-11 rounded-xl font-bold gap-2"
              >
                {downloadingPng ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImageIcon className="w-4 h-4" />
                )}
                Save Image (PNG)
              </Button>
              <Button
                variant="outline"
                onClick={handleNativeShare}
                disabled={sharingNative}
                className="h-11 rounded-xl border-primary/30 text-primary hover:bg-primary/5 font-bold gap-2"
              >
                {sharingNative ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Smartphone className="w-4 h-4" />
                )}
                Share via Device
              </Button>
            </div>

            {/* Social Media Share Strip */}
            <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Share Directly to Social Media
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openSocial(socialLinks.whatsapp)}
                  className="rounded-xl gap-1.5 text-xs font-bold border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openSocial(socialLinks.facebook)}
                  className="rounded-xl gap-1.5 text-xs font-bold border-blue-600/30 text-blue-700 hover:bg-blue-600/10"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Facebook
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openSocial(socialLinks.x)}
                  className="rounded-xl gap-1.5 text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> X / Twitter
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openSocial(socialLinks.linkedin)}
                  className="rounded-xl gap-1.5 text-xs font-bold border-sky-700/30 text-sky-800 hover:bg-sky-700/10"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> LinkedIn
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopyCaption}
                  className="rounded-xl gap-1.5 text-xs font-bold col-span-2 sm:col-span-1"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Post
                    </>
                  )}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed bg-background/80 rounded-xl p-3 border border-border/50 whitespace-pre-line">
                {shareMessage}
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
