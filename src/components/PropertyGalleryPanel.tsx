import React, { useMemo, useRef, useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import {
  Upload,
  Link2,
  Star,
  Trash2,
  Film,
  ImagePlus,
  X,
  Maximize2,
  LogIn,
  ChevronLeft,
  ChevronRight,
  Wand2,
} from 'lucide-react';
import { MediaCategory, PropertyMediaItem } from '../types/atoll';
import { useAuth } from '../context/AuthContext';
import { compressImageFile } from '../utils/imageUpload';

export const MEDIA_CATEGORIES: MediaCategory[] = [
  'Hero',
  'Overwater Villa',
  'Beach Villa',
  'Lagoon & Aerial',
  'Dining & Spa',
  'Transfer',
  'Floor Plan',
];

interface PropertyGalleryPanelProps {
  propertyKey: string;
  propertyName: string;
  fallbackHeroUrl?: string;
  mediaItems: PropertyMediaItem[];
  compact?: boolean;
  onMediaChanged: () => Promise<void> | void;
  onOpenImageStudio?: (propertyKey: string, propertyName: string, sourceImage?: PropertyMediaItem) => void;
  onAnimateInVideoStudio?: (propertyKey: string, propertyName: string, sourceImage: PropertyMediaItem) => void;
}

export function PropertyGalleryPanel({
  propertyKey,
  propertyName,
  fallbackHeroUrl,
  mediaItems,
  compact = false,
  onMediaChanged,
  onOpenImageStudio,
  onAnimateInVideoStudio,
}: PropertyGalleryPanelProps) {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showIngest, setShowIngest] = useState(false);
  const [ingestTab, setIngestTab] = useState<'upload' | 'url'>('upload');
  const [category, setCategory] = useState<MediaCategory>('Overwater Villa');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [makeHero, setMakeHero] = useState(false);
  const [selectedFilePreview, setSelectedFilePreview] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  const propertyPhotos = useMemo(
    () => mediaItems.filter((m) => m.propertyKey === propertyKey),
    [mediaItems, propertyKey]
  );

  const heroItem = useMemo(
    () => propertyPhotos.find((m) => m.isHero) || propertyPhotos[0] || null,
    [propertyPhotos]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageFile(file, 1280, 0.84);
      setSelectedFilePreview(compressed.dataUrl);
      setSelectedFileName(file.name);
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        setTitle(cleanName.slice(0, 80));
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to process selected image.');
    }
  };

  const handleSavePhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const token = await getIdToken();
    if (!token) {
      setError('Sign in with Google to save photos to this property gallery.');
      return;
    }

    const imageUrl = ingestTab === 'upload' ? selectedFilePreview : urlInput.trim();
    if (!imageUrl) {
      setError(ingestTab === 'upload' ? 'Select an image file first.' : 'Enter an image URL.');
      return;
    }

    const finalTitle = title.trim() || `${propertyName} — ${category}`;

    setBusy(true);
    try {
      const res = await fetch('/api/properties/media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          propertyKey,
          propertyName,
          category,
          title: finalTitle,
          caption: caption.trim() || undefined,
          imageUrl,
          source: ingestTab === 'upload' ? 'upload' : 'url',
          isHero: makeHero || propertyPhotos.length === 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save property photo.');
      }

      setTitle('');
      setCaption('');
      setUrlInput('');
      setSelectedFilePreview(null);
      setSelectedFileName('');
      setMakeHero(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setShowIngest(false);
      setNotice(`Added "${finalTitle}" to ${propertyName} gallery.`);
      await onMediaChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save photo.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetHero = async (item: PropertyMediaItem) => {
    setError(null);
    const token = await getIdToken();
    if (!token) {
      setError('Sign in with Google to change the property hero image.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/properties/media/${item.id}/hero`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ propertyKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update hero photo.');
      setNotice(`Updated hero image for ${propertyName}.`);
      await onMediaChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to set hero image.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: PropertyMediaItem) => {
    setError(null);
    const token = await getIdToken();
    if (!token) {
      setError('Sign in with Google to remove photos you uploaded.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/properties/media/${item.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to delete photo.');
      if (lightboxIndex !== null) setLightboxIndex(null);
      setNotice(`Removed "${item.title}" from gallery.`);
      await onMediaChanged();
    } catch (err: any) {
      setError(err?.message || 'Unable to delete photo.');
    } finally {
      setBusy(false);
    }
  };

  const activeLightboxItem =
    lightboxIndex !== null && propertyPhotos[lightboxIndex] ? propertyPhotos[lightboxIndex] : null;

  return (
    <div className="space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-900">Property Photo Gallery</p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
            {propertyPhotos.length} ingested {propertyPhotos.length === 1 ? 'photo' : 'photos'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenImageStudio && (
            <button
              type="button"
              onClick={() => onOpenImageStudio(propertyKey, propertyName, heroItem || undefined)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Wand2 className="w-3 h-3 text-teal-800" />
              <span>AI Studio</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowIngest((v) => !v);
              setError(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-900 text-white text-[11px] font-medium hover:bg-teal-800 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-3 h-3" />
            <span>{showIngest ? 'Close' : 'Add Photo'}</span>
          </button>
        </div>
      </div>

      {/* Hero Preview Frame */}
      {heroItem ? (
        <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10] group">
          {!failedImages[heroItem.id] ? (
            <img
              src={heroItem.imageUrl}
              alt={`${propertyName} — ${heroItem.title}`}
              referrerPolicy="no-referrer"
              onError={() => setFailedImages((prev) => ({ ...prev, [heroItem.id]: true }))}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-4 text-center">
              <p className="text-xs font-medium text-slate-700">{heroItem.title}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Preview unavailable</p>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-teal-200 font-medium">
                {heroItem.isHero ? 'Hero · ' : ''}
                {heroItem.category}
              </p>
              <p className="text-xs font-medium text-white truncate">{heroItem.title}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                setLightboxIndex(propertyPhotos.findIndex((p) => p.id === heroItem.id))
              }
              className="p-1.5 rounded-md bg-black/50 text-white hover:bg-black/75 transition-colors shrink-0"
              aria-label="Open full photo lightbox"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : fallbackHeroUrl ? (
        <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10]">
          <img
            src={fallbackHeroUrl}
            alt={propertyName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-3">
            <p className="text-[11px] text-slate-200">
              Default cover · Ingest photos to build {propertyName}&apos;s dedicated gallery
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center space-y-1.5">
          <p className="text-xs font-medium text-slate-800">No photos ingested yet</p>
          <p className="text-[11px] text-slate-500">
            Upload local photos, link an image URL, or generate visuals in AI Studio for {propertyName}.
          </p>
        </div>
      )}

      {/* Thumbnail Gallery Strip */}
      {propertyPhotos.length > 0 && (
        <div className={`grid ${compact ? 'grid-cols-4' : 'grid-cols-3 sm:grid-cols-5'} gap-2`}>
          {propertyPhotos.map((item, idx) => (
            <div
              key={item.id}
              className={`relative rounded-md overflow-hidden border aspect-[4/3] bg-slate-100 group ${
                item.isHero ? 'border-teal-700 ring-1 ring-teal-700' : 'border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setLightboxIndex(idx)}
                className="w-full h-full block text-left"
                title={`${item.title} (${item.category})`}
              >
                {!failedImages[item.id] ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-500 p-1 text-center">
                    {item.category}
                  </div>
                )}
              </button>
              {item.isHero && (
                <span className="absolute top-1 left-1 px-1 py-0.5 bg-teal-900/90 text-white text-[9px] font-medium rounded">
                  Hero
                </span>
              )}
              <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                {!item.isHero && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSetHero(item);
                    }}
                    className="p-1 rounded bg-slate-950/80 text-amber-300 hover:bg-slate-950"
                    title="Set as Hero photo"
                    aria-label="Set as Hero photo"
                  >
                    <Star className="w-2.5 h-2.5" />
                  </button>
                )}
                {onAnimateInVideoStudio && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAnimateInVideoStudio(propertyKey, propertyName, item);
                    }}
                    className="p-1 rounded bg-slate-950/80 text-teal-300 hover:bg-slate-950"
                    title="Animate in Video Studio"
                    aria-label="Animate in Video Studio"
                  >
                    <Film className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inline Ingestion Form */}
      {showIngest && (
        <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-3">
          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-slate-700">
                Sign in with Google to upload and manage photos for {propertyName}.
              </p>
              <button
                type="button"
                onClick={signInWithGoogle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in with Google</span>
              </button>
            </div>
          ) : (
            <ValidatedForm onSubmit={handleSavePhoto} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setIngestTab('upload')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    ingestTab === 'upload'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload File</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIngestTab('url')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    ingestTab === 'url'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Image URL</span>
                </button>
              </div>

              {ingestTab === 'upload' ? (
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:text-xs file:font-medium file:bg-white file:text-slate-800 hover:file:bg-slate-50"
                  />
                  {selectedFilePreview && (
                    <div className="flex items-center gap-2.5 p-2 rounded-md bg-white border border-slate-200">
                      <img
                        src={selectedFilePreview}
                        alt="Upload preview"
                        className="w-14 h-10 object-cover rounded"
                      />
                      <span className="text-[11px] text-slate-600 truncate">
                        {selectedFileName} (compressed)
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Direct Image URL</span>
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://resort-domain.com/villa-sunset.jpg"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MediaCategory)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    {MEDIA_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Photo Title</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Sunset Water Pool Villa"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Caption (Optional)</span>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="West-facing deck with private lagoon stairs"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </label>

              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={makeHero}
                    onChange={(e) => setMakeHero(e.target.checked)}
                    className="rounded border-slate-300 text-teal-900"
                  />
                  <span>Set as Hero cover</span>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3.5 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {busy ? 'Saving…' : 'Save to Property Gallery'}
                </button>
              </div>
            </ValidatedForm>
          )}
        </div>
      )}

      {error && <p className="text-xs text-red-700">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}

      {/* Fullscreen Lightbox Modal */}
      {activeLightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="bg-white rounded-xl max-w-4xl w-full overflow-hidden border border-slate-200 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">
                  {propertyName} · {activeLightboxItem.category} ·{' '}
                  <span className="font-mono">
                    {(lightboxIndex ?? 0) + 1}/{propertyPhotos.length}
                  </span>
                </p>
                <h4 className="text-sm font-semibold text-slate-900 truncate">
                  {activeLightboxItem.title}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close lightbox"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-slate-950 flex-1 min-h-[280px] flex items-center justify-center overflow-hidden">
              <img
                src={activeLightboxItem.imageUrl}
                alt={activeLightboxItem.title}
                referrerPolicy="no-referrer"
                className="max-h-[62vh] w-auto object-contain"
              />
              {propertyPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev - 1 + propertyPhotos.length) % propertyPhotos.length
                      )
                    }
                    className="absolute left-3 p-2 rounded-lg bg-slate-900/80 text-white hover:bg-slate-900"
                    aria-label="Previous photo"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev + 1) % propertyPhotos.length
                      )
                    }
                    className="absolute right-3 p-2 rounded-lg bg-slate-900/80 text-white hover:bg-slate-900"
                    aria-label="Next photo"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600 max-w-xl">
                {activeLightboxItem.caption || `Source: ${activeLightboxItem.source}`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {!activeLightboxItem.isHero && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSetHero(activeLightboxItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Star className="w-3.5 h-3.5 text-amber-600" />
                    <span>Set as Hero</span>
                  </button>
                )}
                {onOpenImageStudio && (
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxIndex(null);
                      onOpenImageStudio(propertyKey, propertyName, activeLightboxItem);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-teal-800" />
                    <span>AI Edit</span>
                  </button>
                )}
                {onAnimateInVideoStudio && (
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxIndex(null);
                      onAnimateInVideoStudio(propertyKey, propertyName, activeLightboxItem);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Animate to Video</span>
                  </button>
                )}
                {user && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(activeLightboxItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
