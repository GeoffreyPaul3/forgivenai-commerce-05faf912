import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Video,
  Image as ImageIcon,
  FileText,
  Share2,
  Copy,
  Download,
  ExternalLink,
  Sparkles,
  CheckCircle2,
  Play,
  Maximize2,
  Loader2,
  ClipboardCheck,
  AlertCircle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import type { Tables } from "@/integrations/supabase/types";

type ContentRow = Tables<"content"> & {
  products: { name: string; description: string | null } | null;
};

// ─── Media & Sharing Helpers ─────────────────────────────────────────────────

function isVideoAsset(item: Pick<ContentRow, "type" | "media_url" | "metadata"> | null | undefined): boolean {
  if (!item?.media_url) return false;
  const cleanUrl = item.media_url.toLowerCase().split("?")[0];
  const meta = (item.metadata ?? null) as Record<string, unknown> | null;
  return (
    item.type === "ugc" ||
    item.type === "video" ||
    meta?.is_ugc_video === true ||
    /\.(mp4|webm|mov|m4v|ogg)$/i.test(cleanUrl)
  );
}

function isImageAsset(item: Pick<ContentRow, "type" | "media_url" | "metadata"> | null | undefined): boolean {
  return Boolean(item?.media_url) && !isVideoAsset(item);
}

function formatTypeLabel(type: string): string {
  if (type === "ugc") return "UGC Video";
  if (type === "ai_visual") return "Influencer Campaign";
  if (type === "campaign") return "Campaign";
  if (type === "social_post") return "Social Post";
  return type.replace(/_/g, " ");
}

function getAbsoluteMediaUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${window.location.origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

function getMediaExtension(url: string, mimeType: string, isVideo: boolean): string {
  const cleanMime = mimeType.toLowerCase().split(";")[0].trim();
  const mimeMap: Record<string, string> = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  if (mimeMap[cleanMime]) return mimeMap[cleanMime];

  const cleanUrl = url.toLowerCase().split("?")[0].split("#")[0];
  const match = cleanUrl.match(/\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp|gif)$/);
  if (match) return match[1] === "jpeg" ? "jpg" : match[1];
  return isVideo ? "mp4" : "jpg";
}

function buildSafeFilename(item: ContentRow, ext: string): string {
  const prefix = isVideoAsset(item) ? "fsc-ugc" : "fsc-campaign";
  const slug = (item.title || item.products?.name || item.id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const shortId = item.id.slice(0, 6);
  return `${prefix}-${slug || "asset"}-${shortId}.${ext}`;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function convertImageBlobToPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((png) => {
      if (png) resolve(png);
      else reject(new Error("PNG conversion failed"));
    }, "image/png");
  });
}

function canDeviceShareFiles(file: File): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

interface PreparedMedia {
  file: File;
  blob: Blob;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  supportsNativeFileShare: boolean;
}

export default function AgentContentPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [downloadingBusy, setDownloadingBusy] = useState(false);
  const [copyingImage, setCopyingImage] = useState(false);
  const [imageCopied, setImageCopied] = useState(false);

  // Dialog states
  const [previewItem, setPreviewItem] = useState<ContentRow | null>(null);
  const [downloadTarget, setDownloadTarget] = useState<ContentRow | null>(null);
  const [shareTarget, setShareTarget] = useState<ContentRow | null>(null);
  const [includeMediaLink, setIncludeMediaLink] = useState(true);

  // Prefetched real media file for Download & WhatsApp Share dialogs
  const [preparedShare, setPreparedShare] = useState<PreparedMedia | null>(null);
  const [sharePrepLoading, setSharePrepLoading] = useState(false);
  const [sharePrepError, setSharePrepError] = useState<string | null>(null);
  const mediaBlobCacheRef = useRef<Map<string, PreparedMedia>>(new Map());

  const { data: session } = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });

  const { data: agent } = useQuery({
    queryKey: ["agent-profile", session?.user?.id],
    enabled: !!session?.user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("agents")
        .select("*")
        .eq("user_id", session!.user.id)
        .maybeSingle();
      return data;
    },
  });

  const { data: content, isLoading } = useQuery({
    queryKey: ["agent-published-content"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("content")
        .select("*, products(name, description)")
        .eq("status", "published")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return (data ?? []) as ContentRow[];
    },
  });

  const referralUrl = agent?.referral_code
    ? `${window.location.origin}/shop?ref=${encodeURIComponent(agent.referral_code)}`
    : `${window.location.origin}/shop`;

  const getShareText = (item: ContentRow, options?: { withMediaLink?: boolean }) => {
    const productParam = item.product_id ? `&product=${encodeURIComponent(item.product_id)}` : "";
    const separator = referralUrl.includes("?") ? "&" : "?";
    const link = productParam
      ? `${referralUrl}${referralUrl.includes("?") ? productParam : `${separator}${productParam.slice(1)}`}`
      : referralUrl;
    const description = (item.products?.description || item.body || item.title || "").trim();
    const parts: string[] = [];
    if (description) parts.push(description);
    if (options?.withMediaLink && item.media_url) {
      const label = isVideoAsset(item) ? "Watch video" : "View campaign";
      parts.push(`${label}: ${getAbsoluteMediaUrl(item.media_url)}`);
    }
    parts.push(`Shop here: ${link}`);
    return parts.join("\n\n");
  };

  const prepareMediaFile = async (item: ContentRow): Promise<PreparedMedia> => {
    const cached = mediaBlobCacheRef.current.get(item.id);
    if (cached) return cached;

    if (!item.media_url) {
      throw new Error("This asset has no downloadable media file.");
    }
    const mediaUrl = getAbsoluteMediaUrl(item.media_url);
    const response = await fetch(mediaUrl);
    if (!response.ok) {
      throw new Error(`Could not load media (HTTP ${response.status}).`);
    }
    const blob = await response.blob();
    const isVid = isVideoAsset(item);
    const ext = getMediaExtension(mediaUrl, blob.type, isVid);
    const mimeType =
      blob.type && blob.type !== "application/octet-stream"
        ? blob.type
        : isVid
          ? "video/mp4"
          : `image/${ext === "jpg" ? "jpeg" : ext}`;
    const filename = buildSafeFilename(item, ext);
    const file = new File([blob], filename, { type: mimeType });
    const prepared: PreparedMedia = {
      file,
      blob,
      filename,
      mimeType,
      sizeBytes: blob.size,
      supportsNativeFileShare: canDeviceShareFiles(file),
    };
    mediaBlobCacheRef.current.set(item.id, prepared);
    return prepared;
  };

  // Automatically prefetch real media when the Share to WhatsApp AlertDialog opens
  // so mobile `navigator.share({ files })` runs synchronously inside the user gesture.
  useEffect(() => {
    if (!shareTarget) {
      setPreparedShare(null);
      setSharePrepError(null);
      setSharePrepLoading(false);
      setImageCopied(false);
      return;
    }
    setIncludeMediaLink(Boolean(shareTarget.media_url));
    if (!shareTarget.media_url) {
      setPreparedShare(null);
      setSharePrepError(null);
      setSharePrepLoading(false);
      return;
    }

    let cancelled = false;
    setSharePrepLoading(true);
    setSharePrepError(null);

    prepareMediaFile(shareTarget)
      .then((prepared) => {
        if (!cancelled) setPreparedShare(prepared);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreparedShare(null);
          setSharePrepError(err instanceof Error ? err.message : "Could not load media file.");
        }
      })
      .finally(() => {
        if (!cancelled) setSharePrepLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareTarget?.id]);

  const copyPromotion = async (item: ContentRow, withMediaLink = false) => {
    const text = getShareText(item, { withMediaLink });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      toast({
        title: "Promotion Copied!",
        description: withMediaLink
          ? "Caption, media link, and referral link ready to paste."
          : "Caption and referral link ready to share.",
      });
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast({
        title: "Copy failed",
        description: "Please select and copy the text manually.",
        variant: "destructive",
      });
    }
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
  };

  const handleConfirmDownload = async (item: ContentRow, alsoCopyCaption = false) => {
    if (!item.media_url) return;
    setDownloadingBusy(true);
    try {
      const prepared = await prepareMediaFile(item);
      triggerBlobDownload(prepared.blob, prepared.filename);
      if (alsoCopyCaption) {
        await navigator.clipboard.writeText(getShareText(item)).catch(() => {});
      }
      toast({
        title: "Download started",
        description: alsoCopyCaption
          ? `${prepared.filename} saved and promotion caption copied.`
          : `${prepared.filename} (${formatFileSize(prepared.sizeBytes) || "media file"}) saved.`,
      });
      setDownloadTarget(null);
    } catch (err) {
      console.error("Download failed:", err);
      toast({
        title: "Download failed",
        description: "Could not download this file directly. Try opening the original file to save it.",
        variant: "destructive",
      });
    } finally {
      setDownloadingBusy(false);
    }
  };

  const handleCopyImageToClipboard = async () => {
    if (!preparedShare || !shareTarget || !isImageAsset(shareTarget)) return;
    setCopyingImage(true);
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        throw new Error("Image clipboard copy is not supported in this browser.");
      }
      const pngBlob = await convertImageBlobToPng(preparedShare.blob);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      setImageCopied(true);
      toast({
        title: "Campaign image copied!",
        description: "Open WhatsApp Web and press Ctrl+V (or Cmd+V) to paste the real photo.",
      });
      setTimeout(() => setImageCopied(false), 3000);
    } catch (err) {
      console.warn("Clipboard image copy failed:", err);
      toast({
        title: "Couldn't copy image directly",
        description: "Download the image and attach it in WhatsApp instead.",
        variant: "destructive",
      });
    } finally {
      setCopyingImage(false);
    }
  };

  const handleNativeShareRealMedia = async () => {
    if (!shareTarget) return;
    setSharingBusy(true);
    try {
      const text = getShareText(shareTarget, { withMediaLink: false });
      if (preparedShare?.supportsNativeFileShare) {
        await navigator.share({
          files: [preparedShare.file],
          text,
        });
        toast({
          title: "Shared with real media!",
          description: `${isVideoAsset(shareTarget) ? "Video" : "Image"} and referral caption handed to WhatsApp.`,
        });
        setShareTarget(null);
        return;
      }
      if (typeof navigator.share === "function") {
        await navigator.share({
          text: getShareText(shareTarget, { withMediaLink: includeMediaLink }),
        });
        setShareTarget(null);
      }
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name !== "AbortError") {
        console.error("Native share failed:", err);
        toast({
          title: "Direct share unavailable",
          description: "Use Download or Open WhatsApp Web below to share the real asset.",
          variant: "destructive",
        });
      }
    } finally {
      setSharingBusy(false);
    }
  };

  const handleOpenWhatsAppWeb = async (downloadFirst: boolean) => {
    if (!shareTarget) return;
    if (downloadFirst && shareTarget.media_url) {
      try {
        const prepared = preparedShare ?? (await prepareMediaFile(shareTarget));
        triggerBlobDownload(prepared.blob, prepared.filename);
      } catch (err) {
        console.warn("Download before WhatsApp failed:", err);
      }
    }
    const text = getShareText(shareTarget, { withMediaLink: includeMediaLink });
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    toast({
      title: downloadFirst ? "File saved & WhatsApp opened" : "WhatsApp opened",
      description: downloadFirst
        ? "Attach the downloaded file in WhatsApp alongside the pre-filled caption."
        : includeMediaLink
          ? "Pre-filled with your caption, direct media link, and referral link."
          : "Pre-filled with your promotion caption and referral link.",
    });
    setShareTarget(null);
  };

  const filteredContent = useMemo(() => {
    return (content ?? []).filter((item) => {
      if (activeTab === "all") return true;
      if (activeTab === "videos") return item.type === "ugc" || item.type === "video" || isVideoAsset(item);
      if (activeTab === "campaigns") return item.type === "ai_visual" || item.type === "campaign";
      if (activeTab === "posts") return item.type === "social_post" || item.type === "description";
      return true;
    });
  }, [content, activeTab]);

  const previewFilename = useMemo(() => {
    if (!downloadTarget?.media_url) return "";
    const isVid = isVideoAsset(downloadTarget);
    const ext = getMediaExtension(downloadTarget.media_url, "", isVid);
    return buildSafeFilename(downloadTarget, ext);
  }, [downloadTarget]);

  const sharePreviewText = shareTarget
    ? getShareText(shareTarget, { withMediaLink: includeMediaLink && !preparedShare?.supportsNativeFileShare })
    : "";

  const canClipboardImage =
    Boolean(shareTarget && isImageAsset(shareTarget)) &&
    typeof ClipboardItem !== "undefined" &&
    Boolean(navigator.clipboard?.write);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-4">
        <div className="w-12 h-12 rounded-full border-4 border-primary border-t-transparent animate-spin" />
        <p className="text-muted-foreground font-body animate-pulse">Loading promotion kit...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-20">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <h2 className="font-heading text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-primary to-gold">
            Promotion Kit
          </h2>
          <p className="text-muted-foreground font-body">
            Watch UGC videos, view influencer campaigns, and share real media with your referral link built-in.
          </p>
        </div>
        <div className="flex items-center gap-3 bg-muted/30 px-4 py-3 rounded-2xl border border-border shadow-sm">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Share2 className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Your Referral Code</p>
            <p className="font-heading font-bold text-foreground">{agent?.referral_code || "---"}</p>
          </div>
        </div>
      </header>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-8">
        <TabsList className="bg-muted/50 p-1 rounded-xl border border-border inline-flex h-auto flex-wrap">
          <TabsTrigger value="all" className="rounded-lg py-2.5 px-5 gap-2">
            <Sparkles className="w-4 h-4" /> All Assets
          </TabsTrigger>
          <TabsTrigger value="videos" className="rounded-lg py-2.5 px-5 gap-2">
            <Video className="w-4 h-4" /> UGC Videos
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="rounded-lg py-2.5 px-5 gap-2">
            <ImageIcon className="w-4 h-4" /> Influencer Campaigns
          </TabsTrigger>
          <TabsTrigger value="posts" className="rounded-lg py-2.5 px-5 gap-2">
            <FileText className="w-4 h-4" /> Social Posts
          </TabsTrigger>
        </TabsList>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          <AnimatePresence mode="popLayout">
            {filteredContent.length === 0 ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="col-span-full py-20 text-center border-2 border-dashed border-border rounded-3xl bg-muted/5"
              >
                <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center mx-auto mb-4">
                  <Sparkles className="w-8 h-8 text-muted-foreground/30" />
                </div>
                <h3 className="font-heading text-xl font-bold">No assets found</h3>
                <p className="text-muted-foreground font-body mt-2">Check back later for new marketing content.</p>
              </motion.div>
            ) : (
              filteredContent.map((item, idx) => {
                const isVid = isVideoAsset(item);
                const isImg = isImageAsset(item);

                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ delay: idx * 0.04 }}
                    className="group flex flex-col bg-card border border-border rounded-3xl overflow-hidden hover:shadow-2xl hover:border-primary/20 transition-all duration-300"
                  >
                    {/* Media Preview Section (clickable to watch / view fullscreen) */}
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className={`${isVid ? "aspect-[4/5]" : isImg ? "aspect-[4/5]" : "min-h-[180px]"} w-full bg-muted relative overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
                      aria-label={isVid ? `Watch ${item.title || "UGC video"}` : isImg ? `View ${item.title || "campaign image"}` : `Read ${item.title || "post"}`}
                    >
                      {isVid && item.media_url ? (
                        <div className="w-full h-full relative group/video">
                          <video
                            src={item.media_url}
                            className="w-full h-full object-cover"
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
                            onMouseLeave={(e) => e.currentTarget.pause()}
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover/video:bg-black/15 transition-colors z-20">
                            <span className="w-14 h-14 rounded-full bg-black/55 backdrop-blur-sm border border-white/30 flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
                              <Play className="w-6 h-6 text-white fill-white ml-0.5" />
                            </span>
                          </div>
                        </div>
                      ) : isImg && item.media_url ? (
                        <div className="w-full h-full relative">
                          <img
                            src={item.media_url}
                            alt={item.title || "Influencer campaign"}
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center z-20">
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-black/60 backdrop-blur-sm text-white text-xs font-bold px-3.5 py-2 flex items-center gap-1.5 shadow-md">
                              <Maximize2 className="w-3.5 h-3.5" /> View Full Campaign
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-primary/5 p-6 text-center">
                          <FileText className="w-12 h-12 text-primary opacity-25 mb-3" />
                          <span className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                            Text Only Asset
                          </span>
                          <span className="text-[11px] text-primary font-semibold mt-1.5">
                            Tap to read full post
                          </span>
                        </div>
                      )}

                      {/* Type Badge Overlay */}
                      <div className="absolute top-3.5 left-3.5 z-30">
                        <Badge className="bg-background/85 backdrop-blur-md text-foreground font-bold shadow-sm border-0">
                          {formatTypeLabel(item.type)}
                        </Badge>
                      </div>

                      {/* Mobile-friendly action pill */}
                      {item.media_url && (
                        <div className="absolute bottom-3.5 left-3.5 z-30">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-[11px] font-semibold px-3 py-1">
                            {isVid ? <Play className="w-3 h-3 fill-white" /> : <Maximize2 className="w-3 h-3" />}
                            {isVid ? "Watch" : "View"}
                          </span>
                        </div>
                      )}
                    </button>

                    {/* Content Info Section */}
                    <div className="p-5 flex-1 flex flex-col space-y-4">
                      <div>
                        <h3 className="font-heading font-bold text-lg leading-tight mb-1.5 line-clamp-1">
                          {item.title || formatTypeLabel(item.type)}
                        </h3>
                        {item.products?.name && (
                          <p className="text-[11px] font-semibold text-primary mb-1.5 line-clamp-1">
                            Product: {item.products.name}
                          </p>
                        )}
                        <p className="text-sm font-body text-muted-foreground line-clamp-3 leading-relaxed">
                          {item.body || item.products?.description || "Ready-to-share promotional asset."}
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 mt-auto">
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            onClick={() => copyPromotion(item)}
                            className="w-full gap-1.5 rounded-xl h-10 text-xs font-bold shadow-sm"
                            variant={copiedId === item.id ? "default" : "secondary"}
                          >
                            {copiedId === item.id ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy Text</span>
                              </>
                            )}
                          </Button>
                          {item.media_url ? (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setDownloadTarget(item)}
                              className="w-full gap-1.5 rounded-xl h-10 text-xs font-bold"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setPreviewItem(item)}
                              className="w-full gap-1.5 rounded-xl h-10 text-xs font-bold"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Read</span>
                            </Button>
                          )}
                        </div>
                        <Button
                          type="button"
                          onClick={() => setShareTarget(item)}
                          className="w-full gap-2 rounded-xl h-11 font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                        >
                          <Share2 className="w-4 h-4" />
                          <span>Share to WhatsApp</span>
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                );
              })
            )}
          </AnimatePresence>
        </div>
      </Tabs>

      {/* ─── Full Media Viewer Dialog (Watch UGC Videos & View Campaigns) ─── */}
      <Dialog open={!!previewItem} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl">
          {previewItem && (
            <>
              <DialogHeader className="space-y-2 text-left">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="bg-primary/10 text-primary border-0 font-bold">
                    {formatTypeLabel(previewItem.type)}
                  </Badge>
                  {previewItem.products?.name && (
                    <Badge variant="outline" className="font-semibold">
                      {previewItem.products.name}
                    </Badge>
                  )}
                </div>
                <DialogTitle className="font-heading text-xl sm:text-2xl font-bold leading-tight">
                  {previewItem.title || formatTypeLabel(previewItem.type)}
                </DialogTitle>
                <DialogDescription className="font-body">
                  Preview the full asset, copy your referral caption, download, or share directly to WhatsApp.
                </DialogDescription>
              </DialogHeader>

              {isVideoAsset(previewItem) && previewItem.media_url && (
                <div className="rounded-2xl overflow-hidden bg-black border border-border">
                  <video
                    key={previewItem.id}
                    src={previewItem.media_url}
                    controls
                    autoPlay
                    playsInline
                    preload="metadata"
                    className="w-full max-h-[60vh] object-contain mx-auto"
                  />
                </div>
              )}

              {isImageAsset(previewItem) && previewItem.media_url && (
                <div className="rounded-2xl overflow-hidden bg-muted/40 border border-border flex items-center justify-center">
                  <img
                    src={previewItem.media_url}
                    alt={previewItem.title || "Campaign preview"}
                    className="w-full max-h-[60vh] object-contain"
                  />
                </div>
              )}

              {(previewItem.body || previewItem.products?.description) && (
                <div className="rounded-2xl border border-border bg-muted/30 p-4 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                    Caption / Script
                  </p>
                  <p className="text-sm font-body text-foreground whitespace-pre-wrap leading-relaxed">
                    {previewItem.body || previewItem.products?.description}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    className="gap-1.5 rounded-xl font-bold"
                    onClick={() => copyPromotion(previewItem)}
                  >
                    <Copy className="w-4 h-4" />
                    Copy Caption + Link
                  </Button>
                  {previewItem.media_url && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-1.5 rounded-xl font-bold"
                        onClick={() => setDownloadTarget(previewItem)}
                      >
                        <Download className="w-4 h-4" />
                        Download
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="gap-1.5 rounded-xl font-semibold"
                        onClick={() => window.open(getAbsoluteMediaUrl(previewItem.media_url!), "_blank", "noopener,noreferrer")}
                      >
                        <ExternalLink className="w-4 h-4" />
                        Open Original
                      </Button>
                    </>
                  )}
                </div>

                <Button
                  type="button"
                  className="gap-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    setShareTarget(target);
                  }}
                >
                  <Share2 className="w-4 h-4" />
                  Share to WhatsApp
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Download Confirmation AlertDialog ─── */}
      <AlertDialog
        open={!!downloadTarget}
        onOpenChange={(open) => {
          if (!open && !downloadingBusy) setDownloadTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-3xl max-w-md">
          {downloadTarget && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="font-heading text-xl font-bold flex items-center gap-2">
                  <Download className="w-5 h-5 text-primary" />
                  Download Marketing Asset?
                </AlertDialogTitle>
                <AlertDialogDescription className="font-body">
                  Save this {isVideoAsset(downloadTarget) ? "UGC video" : "influencer campaign image"} to your device for posting on WhatsApp Status, Instagram, TikTok, or Facebook.
                </AlertDialogDescription>
              </AlertDialogHeader>

              <div className="flex items-center gap-3 rounded-2xl border border-border bg-muted/30 p-3">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-black/10 shrink-0 flex items-center justify-center">
                  {isVideoAsset(downloadTarget) && downloadTarget.media_url ? (
                    <video
                      src={downloadTarget.media_url}
                      muted
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  ) : downloadTarget.media_url ? (
                    <img
                      src={downloadTarget.media_url}
                      alt={downloadTarget.title || "Asset preview"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileText className="w-6 h-6 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold text-foreground truncate">
                    {downloadTarget.title || formatTypeLabel(downloadTarget.type)}
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground truncate">
                    {previewFilename}
                  </p>
                  <Badge variant="secondary" className="text-[10px] font-bold">
                    {formatTypeLabel(downloadTarget.type)}
                  </Badge>
                </div>
              </div>

              <AlertDialogFooter className="flex-col sm:flex-col gap-2 sm:space-x-0">
                <AlertDialogAction
                  disabled={downloadingBusy}
                  onClick={(e) => {
                    e.preventDefault();
                    void handleConfirmDownload(downloadTarget, true);
                  }}
                  className="w-full rounded-xl h-11 font-bold gap-2"
                >
                  {downloadingBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {downloadingBusy ? "Downloading..." : "Download & Copy Caption"}
                </AlertDialogAction>
                <div className="grid grid-cols-2 gap-2 w-full">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={downloadingBusy}
                    onClick={() => void handleConfirmDownload(downloadTarget, false)}
                    className="rounded-xl h-10 text-xs font-bold gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    File Only
                  </Button>
                  <AlertDialogCancel
                    disabled={downloadingBusy}
                    className="mt-0 rounded-xl h-10 text-xs font-bold"
                  >
                    Cancel
                  </AlertDialogCancel>
                </div>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Real Media Share to WhatsApp AlertDialog ─── */}
      <AlertDialog
        open={!!shareTarget}
        onOpenChange={(open) => {
          if (!open && !sharingBusy) setShareTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-3xl max-w-lg max-h-[92vh] overflow-y-auto">
          {shareTarget && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="font-heading text-xl font-bold flex items-center gap-2">
                  <Share2 className="w-5 h-5 text-emerald-600" />
                  Share Real {isVideoAsset(shareTarget) ? "Video" : isImageAsset(shareTarget) ? "Campaign" : "Post"} to WhatsApp
                </AlertDialogTitle>
                <AlertDialogDescription className="font-body">
                  {shareTarget.media_url
                    ? preparedShare?.supportsNativeFileShare
                      ? `Ready to attach the real ${isVideoAsset(shareTarget) ? "UGC video" : "campaign image"} with your referral caption straight into WhatsApp.`
                      : "Your browser can't attach binary files directly to WhatsApp Web links — copy/download the real media below or include the direct media link so customers receive the actual visual."
                    : "Share this promotion post with your built-in referral link."}
                </AlertDialogDescription>
              </AlertDialogHeader>

              {/* Media Status Preview Card */}
              {shareTarget.media_url && (
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-muted/30 p-3">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-black/10 shrink-0 flex items-center justify-center">
                    {isVideoAsset(shareTarget) ? (
                      <video
                        src={shareTarget.media_url}
                        muted
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={shareTarget.media_url}
                        alt={shareTarget.title || "Campaign"}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-bold text-foreground truncate">
                      {shareTarget.title || formatTypeLabel(shareTarget.type)}
                    </p>
                    {sharePrepLoading ? (
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                        Preparing real media file...
                      </p>
                    ) : sharePrepError ? (
                      <p className="text-xs text-amber-600 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Media file couldn't preload — direct link included instead.
                      </p>
                    ) : preparedShare ? (
                      <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Real media ready · {formatFileSize(preparedShare.sizeBytes)} ({preparedShare.filename.split(".").pop()?.toUpperCase()})
                      </p>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Toggle direct media link for WhatsApp Web / text fallback */}
              {shareTarget.media_url && !preparedShare?.supportsNativeFileShare && (
                <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer select-none px-1">
                  <input
                    type="checkbox"
                    checked={includeMediaLink}
                    onChange={(e) => setIncludeMediaLink(e.target.checked)}
                    className="rounded border-border accent-emerald-600 w-4 h-4"
                  />
                  <span>
                    Include direct playable/viewable {isVideoAsset(shareTarget) ? "video" : "image"} link in the WhatsApp message
                  </span>
                </label>
              )}

              {/* Message Preview */}
              <div className="rounded-2xl border border-border bg-muted/20 p-3 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  WhatsApp Message Preview
                </p>
                <p className="text-xs font-body text-foreground whitespace-pre-wrap break-words max-h-28 overflow-y-auto leading-relaxed">
                  {sharePreviewText}
                </p>
              </div>

              <AlertDialogFooter className="flex-col sm:flex-col gap-2 sm:space-x-0">
                {preparedShare?.supportsNativeFileShare ? (
                  <AlertDialogAction
                    disabled={sharingBusy}
                    onClick={(e) => {
                      e.preventDefault();
                      void handleNativeShareRealMedia();
                    }}
                    className="w-full rounded-xl h-11 font-bold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {sharingBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Share2 className="w-4 h-4" />
                    )}
                    Send Real {isVideoAsset(shareTarget) ? "Video" : "Image"} to WhatsApp
                  </AlertDialogAction>
                ) : (
                  <>
                    {shareTarget.media_url && (
                      <Button
                        type="button"
                        disabled={sharePrepLoading}
                        onClick={() => void handleOpenWhatsAppWeb(true)}
                        className="w-full rounded-xl h-11 font-bold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <Download className="w-4 h-4" />
                        Save Real {isVideoAsset(shareTarget) ? "Video" : "Image"} &amp; Open WhatsApp
                      </Button>
                    )}

                    <div className={`grid ${canClipboardImage ? "grid-cols-2" : "grid-cols-1"} gap-2 w-full`}>
                      {canClipboardImage && (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={sharePrepLoading || !preparedShare || copyingImage}
                          onClick={() => void handleCopyImageToClipboard()}
                          className="rounded-xl h-10 text-xs font-bold gap-1.5"
                        >
                          {copyingImage ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : imageCopied ? (
                            <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <ImageIcon className="w-3.5 h-3.5" />
                          )}
                          {imageCopied ? "Photo Copied! Paste in WA" : "Copy Photo for Paste"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant={shareTarget.media_url ? "outline" : "default"}
                        onClick={() => void handleOpenWhatsAppWeb(false)}
                        className={`rounded-xl h-10 text-xs font-bold gap-1.5 ${
                          !shareTarget.media_url ? "bg-emerald-600 hover:bg-emerald-700 text-white h-11 text-sm" : ""
                        }`}
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        {shareTarget.media_url ? "Open WhatsApp with Media Link" : "Open WhatsApp"}
                      </Button>
                    </div>
                  </>
                )}

                <AlertDialogCancel
                  disabled={sharingBusy}
                  className="mt-0 w-full rounded-xl h-10 text-xs font-bold"
                >
                  Close
                </AlertDialogCancel>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
