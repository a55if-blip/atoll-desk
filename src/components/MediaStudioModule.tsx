import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import {
  Wand2,
  Film,
  Search,
  Upload,
  Sparkles,
  LogIn,
  CheckCircle2,
  AlertCircle,
  Play,
  Globe,
} from 'lucide-react';
import {
  CatalogProperty,
  MediaCategory,
  Property,
  PropertyMediaItem,
  PropertyVideoItem,
} from '../types/atoll';
import { useAuth } from '../context/AuthContext';
import { compressImageFile, urlToCompressedDataUrl } from '../utils/imageUpload';
import { MEDIA_CATEGORIES, PropertyGalleryPanel } from './PropertyGalleryPanel';

interface MediaStudioModuleProps {
  properties: Property[];
  catalogProperties: CatalogProperty[];
  propertyMedia: PropertyMediaItem[];
  propertyVideos: PropertyVideoItem[];
  initialTab?: 'image' | 'video';
  initialPropertyKey?: string | null;
  initialPropertyName?: string | null;
  initialSourceImage?: PropertyMediaItem | null;
  onClearInitialTarget: () => void;
  onMediaChanged: () => Promise<void>;
  onVideosChanged: () => Promise<void>;
}

interface PropertyOption {
  key: string;
  name: string;
  subtitle: string;
  fallbackUrl?: string;
}

export function MediaStudioModule({
  properties,
  catalogProperties,
  propertyMedia,
  propertyVideos,
  initialTab = 'image',
  initialPropertyKey,
  initialPropertyName,
  initialSourceImage,
  onClearInitialTarget,
  onMediaChanged,
  onVideosChanged,
}: MediaStudioModuleProps) {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const [studioTab, setStudioTab] = useState<'image' | 'video'>(initialTab);
  const [propQuery, setPropQuery] = useState('');

  // Active target property
  const [selectedKey, setSelectedKey] = useState<string>(
    initialPropertyKey || properties[0]?.id || 'prop-reethirah'
  );
  const [selectedName, setSelectedName] = useState<string>(
    initialPropertyName || properties[0]?.name || 'One&Only Reethi Rah'
  );

  // Image Studio state
  const [imagePrompt, setImagePrompt] = useState(
    'Editorial architectural photography of a Maldives overwater pool villa at golden hour, turquoise coral lagoon, warm teak sun deck, crisp natural daylight, ultra-clean luxury hospitality brochure quality.'
  );
  const [imageAspect, setImageAspect] = useState<'16:9' | '4:3' | '1:1' | '3:4' | '9:16'>('16:9');
  const [imageSize, setImageSize] = useState<'1K' | '2K'>('1K');
  const [imageCategory, setImageCategory] = useState<MediaCategory>('Overwater Villa');
  const [imageTitle, setImageTitle] = useState('');
  const [useImageSearchGrounding, setUseImageSearchGrounding] = useState(false);
  const [saveAsHero, setSaveAsHero] = useState(false);
  const [editRefDataUrl, setEditRefDataUrl] = useState<string | null>(null);
  const [editRefLabel, setEditRefLabel] = useState<string>('');
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);
  const [generatedImageNote, setGeneratedImageNote] = useState<string | null>(null);
  const editFileRef = useRef<HTMLInputElement | null>(null);

  // Video Studio state
  const [videoPrompt, setVideoPrompt] = useState(
    'Slow cinematic drone push-in over turquoise Maldives lagoon toward timber overwater pool villas, gentle ripples shimmering in warm sunrise light, calm resort atmosphere.'
  );
  const [videoAspect, setVideoAspect] = useState<'16:9' | '9:16'>('16:9');
  const [videoDuration, setVideoDuration] = useState<'5s' | '6s' | '8s'>('6s');
  const [videoSourceDataUrl, setVideoSourceDataUrl] = useState<string | null>(null);
  const [videoSourceTitle, setVideoSourceTitle] = useState<string>('');
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [latestVideoUrl, setLatestVideoUrl] = useState<string | null>(null);
  const videoFileRef = useRef<HTMLInputElement | null>(null);

  // Sync handoffs from other modules (e.g., "AI Edit" or "Animate to Video")
  useEffect(() => {
    if (initialPropertyKey && initialPropertyName) {
      setSelectedKey(initialPropertyKey);
      setSelectedName(initialPropertyName);
      setStudioTab(initialTab);
      if (initialSourceImage) {
        urlToCompressedDataUrl(initialSourceImage.imageUrl, 1280, 0.86)
          .then((res) => {
            if (initialTab === 'video') {
              setVideoSourceDataUrl(res.dataUrl);
              setVideoSourceTitle(initialSourceImage.title);
              setVideoPrompt(
                `Smooth cinematic motion bringing ${initialPropertyName} (${initialSourceImage.title}) to life, gentle turquoise ocean ripples and palm breeze in golden Maldives light.`
              );
            } else {
              setEditRefDataUrl(res.dataUrl);
              setEditRefLabel(initialSourceImage.title);
              setImagePrompt(
                `Enhance lighting and architectural framing of ${initialPropertyName} (${initialSourceImage.title}) into warm Maldives golden-hour editorial resort photography while preserving exact structure.`
              );
            }
          })
          .catch(() => {
            // Non-CORS external URL fallback: leave reference empty and let operator upload
          });
      }
      onClearInitialTarget();
    }
  }, [initialPropertyKey, initialPropertyName, initialTab, initialSourceImage, onClearInitialTarget]);

  // Unified searchable property options (Active Commercial + Official 1,044 Register)
  const propertyOptions = useMemo<PropertyOption[]>(() => {
    const q = propQuery.trim().toLowerCase();
    const list: PropertyOption[] = [];
    const seen = new Set<string>();

    for (const p of properties) {
      if (
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.atoll.toLowerCase().includes(q)
      ) {
        seen.add(p.id);
        list.push({
          key: p.id,
          name: p.name,
          subtitle: `${p.atoll} · Active Commercial`,
          fallbackUrl: p.imageUrl,
        });
      }
    }

    for (const cp of catalogProperties) {
      if (list.length >= 60) break;
      if (
        !q ||
        cp.name.toLowerCase().includes(q) ||
        cp.atoll.toLowerCase().includes(q) ||
        cp.island.toLowerCase().includes(q)
      ) {
        if (!seen.has(cp.id)) {
          seen.add(cp.id);
          list.push({
            key: cp.id,
            name: cp.name,
            subtitle: `${cp.atoll} Atoll · ${cp.kind} (#${cp.index})`,
          });
        }
      }
    }
    return list;
  }, [properties, catalogProperties, propQuery]);

  const currentFallbackHero = useMemo(
    () => properties.find((p) => p.id === selectedKey)?.imageUrl,
    [properties, selectedKey]
  );

  const scopedPhotos = useMemo(
    () => propertyMedia.filter((m) => m.propertyKey === selectedKey),
    [propertyMedia, selectedKey]
  );

  const scopedVideos = useMemo(
    () => propertyVideos.filter((v) => v.propertyKey === selectedKey),
    [propertyVideos, selectedKey]
  );

  const handleLoadRefForEdit = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await compressImageFile(file, 1280, 0.86);
      setEditRefDataUrl(res.dataUrl);
      setEditRefLabel(file.name);
    } catch (err: any) {
      setImageError(err?.message || 'Unable to load reference image.');
    }
  };

  const handleLoadFrameForVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await compressImageFile(file, 1280, 0.86);
      setVideoSourceDataUrl(res.dataUrl);
      setVideoSourceTitle(file.name);
    } catch (err: any) {
      setVideoError(err?.message || 'Unable to load starting photo.');
    }
  };

  const handleBindGalleryPhotoToVideo = async (item: PropertyMediaItem) => {
    setVideoError(null);
    try {
      const res = await urlToCompressedDataUrl(item.imageUrl, 1280, 0.86);
      setVideoSourceDataUrl(res.dataUrl);
      setVideoSourceTitle(item.title);
      setStudioTab('video');
    } catch {
      setVideoError(
        'That external image URL blocks browser canvas reading. Upload a local photo or use an AI-generated gallery photo to animate.'
      );
    }
  };

  const handleBindGalleryPhotoToEdit = async (item: PropertyMediaItem) => {
    setImageError(null);
    try {
      const res = await urlToCompressedDataUrl(item.imageUrl, 1280, 0.86);
      setEditRefDataUrl(res.dataUrl);
      setEditRefLabel(item.title);
      setStudioTab('image');
    } catch {
      setImageError(
        'That external URL blocks browser canvas reading. Upload a local photo or select an uploaded/AI photo to edit.'
      );
    }
  };

  const handleGenerateImage = async (e: React.FormEvent) => {
    e.preventDefault();
    setImageError(null);
    setGeneratedImageNote(null);

    const token = await getIdToken();
    if (!token) {
      setImageError('Sign in with Google to generate and save property photography.');
      return;
    }

    setImageLoading(true);
    try {
      const res = await fetch('/api/media/image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: imagePrompt,
          aspectRatio: imageAspect,
          imageSize,
          sourceImageDataUrl: editRefDataUrl || undefined,
          useSearchGrounding: useImageSearchGrounding,
          saveToGallery: true,
          propertyKey: selectedKey,
          propertyName: selectedName,
          category: imageCategory,
          title: imageTitle.trim() || `${selectedName} — ${imageCategory}`,
          isHero: saveAsHero,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Image generation failed.');

      setGeneratedImageUrl(data.imageUrl);
      setGeneratedImageNote(
        `Saved directly to ${selectedName}'s gallery (${editRefDataUrl ? 'AI Edited' : 'AI Generated'}).`
      );
      setImageTitle('');
      await onMediaChanged();
    } catch (err: any) {
      setImageError(err?.message || 'Unable to generate image.');
    } finally {
      setImageLoading(false);
    }
  };

  const handleGenerateVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    setVideoError(null);

    const token = await getIdToken();
    if (!token) {
      setVideoError('Sign in with Google to generate or animate resort videos.');
      return;
    }

    setVideoLoading(true);
    try {
      const res = await fetch('/api/media/video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: videoPrompt,
          aspectRatio: videoAspect,
          duration: videoDuration,
          sourceImageDataUrl: videoSourceDataUrl || undefined,
          sourceImageTitle: videoSourceTitle || undefined,
          propertyKey: selectedKey,
          propertyName: selectedName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Video generation failed.');

      setLatestVideoUrl(data.videoUrl);
      await onVideosChanged();
    } catch (err: any) {
      setVideoError(err?.message || 'Unable to generate resort video.');
    } finally {
      setVideoLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Studio Header & Property Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Property Media Gallery & Creative Studio
            </h1>
            <p className="text-xs text-slate-500">
              Ingest photos, generate or edit editorial villa visuals, and animate resort previews bound directly to any of the{' '}
              {(catalogProperties.length || 1044).toLocaleString()} Maldives properties
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setStudioTab('image')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                studioTab === 'image'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Image Creation & Editing</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('video')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                studioTab === 'video'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Resort Video & Photo Animation</span>
            </button>
          </div>
        </div>

        {/* Property Binder Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-4 border-t border-slate-100">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={propQuery}
              onChange={(e) => setPropQuery(e.target.value)}
              placeholder="Search any of 1,044 resorts, hotels, or guesthouses..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            />
          </div>
          <div className="lg:col-span-7">
            <select
              value={selectedKey}
              onChange={(e) => {
                const opt = propertyOptions.find((o) => o.key === e.target.value);
                if (opt) {
                  setSelectedKey(opt.key);
                  setSelectedName(opt.name);
                }
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            >
              {!propertyOptions.some((o) => o.key === selectedKey) && (
                <option value={selectedKey}>{selectedName}</option>
              )}
              {propertyOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.name} — {opt.subtitle}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {!user && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-700">
            Sign in with Google to upload photos, run AI image creation/editing, or generate resort videos for{' '}
            <span className="font-semibold text-slate-900">{selectedName}</span>.
          </p>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign in with Google</span>
          </button>
        </div>
      )}

      {/* Main Split: Left = Selected Property Gallery, Right = Active AI Creative Tool */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Persistent Per-Property Gallery */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <p className="text-xs text-teal-800 font-medium">Selected Property Asset Vault</p>
            <h2 className="text-base font-semibold text-slate-900 mt-0.5">{selectedName}</h2>
          </div>

          <PropertyGalleryPanel
            propertyKey={selectedKey}
            propertyName={selectedName}
            fallbackHeroUrl={currentFallbackHero}
            mediaItems={propertyMedia}
            onMediaChanged={onMediaChanged}
            onOpenImageStudio={(_k, _n, img) => {
              if (img) handleBindGalleryPhotoToEdit(img);
              else setStudioTab('image');
            }}
            onAnimateInVideoStudio={(_k, _n, img) => handleBindGalleryPhotoToVideo(img)}
          />

          {/* Quick Pick From Vault */}
          {scopedPhotos.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-xs font-medium text-slate-700">
                Load Existing Gallery Photo into {studioTab === 'image' ? 'Image Editor' : 'Video Animator'}
              </p>
              <div className="flex flex-wrap gap-2">
                {scopedPhotos.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      studioTab === 'image'
                        ? handleBindGalleryPhotoToEdit(item)
                        : handleBindGalleryPhotoToVideo(item)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-800 transition-colors"
                  >
                    <img
                      src={item.imageUrl}
                      alt=""
                      className="w-5 h-4 object-cover rounded-xs"
                    />
                    <span className="truncate max-w-[120px]">{item.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Image Creation/Editing OR Video Studio */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {studioTab === 'image' ? (
            <>
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Property Image Creation & Editing Studio
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Generate editorial visuals from text or upload/pick an existing photo to restyle lighting, weather, or architectural staging
                </p>
              </div>

              <ValidatedForm onSubmit={handleGenerateImage} className="space-y-4 text-xs">
                {/* Optional Source Photo for Editing */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">
                      Source Photo for Editing (Optional — leave empty to generate from scratch)
                    </span>
                    {editRefDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditRefDataUrl(null);
                          setEditRefLabel('');
                          if (editFileRef.current) editFileRef.current.value = '';
                        }}
                        className="text-red-700 hover:underline font-medium"
                      >
                        Clear reference
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={editFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLoadRefForEdit}
                      className="text-xs text-slate-600 file:mr-2.5 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:text-xs file:font-medium file:text-slate-800"
                    />
                    {editRefDataUrl && (
                      <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2 py-1">
                        <img
                          src={editRefDataUrl}
                          alt="Edit source"
                          className="w-10 h-7 object-cover rounded-xs"
                        />
                        <span className="text-[11px] text-slate-700 truncate max-w-[160px]">
                          {editRefLabel}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700">
                    {editRefDataUrl ? 'Editing Instruction' : 'Visual Photography Prompt'}
                  </span>
                  <textarea
                    rows={3}
                    value={imagePrompt}
                    onChange={(e) => setImagePrompt(e.target.value)}
                    placeholder="Describe the villa angle, lagoon lighting, architectural finish, or edit instruction..."
                    className="w-full p-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 resize-none"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Aspect Ratio</span>
                    <select
                      value={imageAspect}
                      onChange={(e) => setImageAspect(e.target.value as any)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    >
                      <option value="16:9">16:9 Widescreen</option>
                      <option value="4:3">4:3 Gallery Card</option>
                      <option value="1:1">1:1 Square</option>
                      <option value="3:4">3:4 Editorial Portrait</option>
                      <option value="9:16">9:16 Vertical Reel</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Resolution</span>
                    <select
                      value={imageSize}
                      onChange={(e) => setImageSize(e.target.value as '1K' | '2K')}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    >
                      <option value="1K">1K Standard</option>
                      <option value="2K">2K High-Detail</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Gallery Category</span>
                    <select
                      value={imageCategory}
                      onChange={(e) => setImageCategory(e.target.value as MediaCategory)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    >
                      {MEDIA_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Title</span>
                    <input
                      type="text"
                      value={imageTitle}
                      onChange={(e) => setImageTitle(e.target.value)}
                      placeholder="Sunset Lagoon Deck"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useImageSearchGrounding}
                        onChange={(e) => setUseImageSearchGrounding(e.target.checked)}
                        className="rounded border-slate-300 text-teal-900"
                      />
                      <span className="inline-flex items-center gap-1">
                        <Globe className="w-3.5 h-3.5 text-teal-800" />
                        Ground with live web &amp; image search
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveAsHero}
                        onChange={(e) => setSaveAsHero(e.target.checked)}
                        className="rounded border-slate-300 text-teal-900"
                      />
                      <span>Set as property Hero</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={imageLoading || !imagePrompt.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {imageLoading
                        ? 'Rendering visual…'
                        : editRefDataUrl
                        ? 'Edit & Save to Gallery'
                        : 'Generate & Save to Gallery'}
                    </span>
                  </button>
                </div>
              </ValidatedForm>

              {imageError && (
                <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{imageError}</span>
                </div>
              )}

              {generatedImageNote && (
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                  <span>{generatedImageNote}</span>
                </div>
              )}

              {generatedImageUrl && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    <img
                      src={generatedImageUrl}
                      alt={`Generated visual for ${selectedName}`}
                      className="w-full max-h-[380px] object-contain bg-slate-950"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setVideoSourceDataUrl(generatedImageUrl);
                        setVideoSourceTitle(`${selectedName} — Studio Visual`);
                        setStudioTab('video');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <Film className="w-3.5 h-3.5 text-teal-800" />
                      <span>Send to Video Animator</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Resort Video Creation &amp; Image-to-Video Studio
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Generate 720p widescreen (16:9) or social vertical (9:16) previews from text prompts or animate any property photo
                </p>
              </div>

              <ValidatedForm onSubmit={handleGenerateVideo} className="space-y-4 text-xs">
                {/* Starting Frame Photo (Optional) */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">
                      Starting Photo to Animate (Optional — leave empty for Text-to-Video)
                    </span>
                    {videoSourceDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setVideoSourceDataUrl(null);
                          setVideoSourceTitle('');
                          if (videoFileRef.current) videoFileRef.current.value = '';
                        }}
                        className="text-red-700 hover:underline font-medium"
                      >
                        Clear photo
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={videoFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLoadFrameForVideo}
                      className="text-xs text-slate-600 file:mr-2.5 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:text-xs file:font-medium file:text-slate-800"
                    />
                    {videoSourceDataUrl && (
                      <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2 py-1">
                        <img
                          src={videoSourceDataUrl}
                          alt="Animation starting frame"
                          className="w-12 h-8 object-cover rounded-xs"
                        />
                        <span className="text-[11px] text-slate-700 truncate max-w-[180px]">
                          {videoSourceTitle}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="font-medium text-slate-700">Motion &amp; Scene Direction</span>
                  <textarea
                    rows={3}
                    value={videoPrompt}
                    onChange={(e) => setVideoPrompt(e.target.value)}
                    placeholder="Describe camera movement, ocean motion, and lighting mood..."
                    className="w-full p-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 resize-none"
                  />
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                  <div className="space-y-1">
                    <span className="font-medium text-slate-700 block">Format</span>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                      {(['16:9', '9:16'] as const).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setVideoAspect(ratio)}
                          className={`py-1.5 rounded-md text-xs font-mono font-medium transition-colors ${
                            videoAspect === ratio
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {ratio}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Clip Length</span>
                    <select
                      value={videoDuration}
                      onChange={(e) => setVideoDuration(e.target.value as '5s' | '6s' | '8s')}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                    >
                      <option value="5s">5 seconds</option>
                      <option value="6s">6 seconds</option>
                      <option value="8s">8 seconds</option>
                    </select>
                  </label>

                  <button
                    type="submit"
                    disabled={videoLoading || !videoPrompt.trim()}
                    className="col-span-2 sm:col-span-1 h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {videoLoading
                        ? 'Generating video…'
                        : videoSourceDataUrl
                        ? 'Animate Photo'
                        : 'Generate Video'}
                    </span>
                  </button>
                </div>

                {videoLoading && (
                  <p className="text-[11px] text-slate-500">
                    Rendering 720p MP4 clip for {selectedName} — this typically takes 20–60 seconds.
                  </p>
                )}
              </ValidatedForm>

              {videoError && (
                <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{videoError}</span>
                </div>
              )}

              {latestVideoUrl && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-medium text-emerald-700">
                    Latest Generated Clip — {selectedName}
                  </p>
                  <video
                    src={latestVideoUrl}
                    controls
                    playsInline
                    className="w-full max-h-[380px] rounded-xl bg-slate-950 border border-slate-200"
                  />
                </div>
              )}

              {/* Saved Video Clips for Selected Property (or All Recent) */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Saved Property Video Reel ({scopedVideos.length})
                  </h3>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {propertyVideos.length} total clips
                  </span>
                </div>
                {scopedVideos.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No video clips saved for {selectedName} yet. Generate one above or animate any photo from the gallery.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {scopedVideos.map((vid) => (
                      <div
                        key={vid.id}
                        className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50"
                      >
                        <video
                          src={vid.videoUrl}
                          controls
                          playsInline
                          className="w-full aspect-video bg-slate-950"
                        />
                        <div className="p-3 space-y-1">
                          <p className="text-[11px] font-mono text-teal-800">
                            {vid.aspectRatio} · {vid.duration}
                            {vid.sourceImageTitle ? ` · From: ${vid.sourceImageTitle}` : ''}
                          </p>
                          <p className="text-xs text-slate-700 line-clamp-2">{vid.prompt}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
