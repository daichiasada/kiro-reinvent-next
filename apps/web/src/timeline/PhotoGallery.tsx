import { Lightbox, type LightboxMedia } from '@astryxdesign/core/Lightbox';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { TimelinePhoto } from '../../../../services/shared/timeline-view-model';
import { photoBlob } from './photo-blobs';

interface GalleryState {
  photos: TimelinePhoto[];
  index: number;
  key: number;
}

const PhotoGalleryContext = createContext<{ open: (photos: TimelinePhoto[], index: number) => void } | null>(
  null,
);

export function usePhotoGallery() {
  const context = useContext(PhotoGalleryContext);
  if (!context) throw new Error('usePhotoGallery must be used inside PhotoGalleryProvider');
  return context;
}

const TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function GalleryLightbox({
  photos,
  startIndex,
  onClose,
}: {
  photos: TimelinePhoto[];
  startIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(startIndex);
  // Created once per open and revoked on close/unmount. The thumbnail grid
  // uses separate object URLs, so the two lifecycles never interfere.
  const [urls] = useState(() => photos.map((photo) => URL.createObjectURL(photoBlob(photo.entryId))));
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);

  const media: LightboxMedia[] = photos.map((photo, i) => ({
    src: urls[i],
    alt: photo.alt,
    caption: `${TIME.format(new Date(photo.start))} ${photo.caption || photo.alt}`,
    type: 'image',
  }));

  return (
    <Lightbox
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      media={media}
      index={index}
      onIndexChange={setIndex}
      hasZoom
    />
  );
}

/**
 * Small gallery context: thumbnails open the Astryx Lightbox with the whole
 * photo group as the gallery, so its prev/next buttons, arrow keys, swipe and
 * counter work without custom navigation code.
 */
export function PhotoGalleryProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GalleryState | null>(null);
  const keyRef = useRef(0);
  const open = useCallback((photos: TimelinePhoto[], index: number) => {
    if (photos.length === 0) return;
    keyRef.current += 1;
    setState({ photos, index: Math.max(0, Math.min(index, photos.length - 1)), key: keyRef.current });
  }, []);
  const value = useMemo(() => ({ open }), [open]);

  return (
    <PhotoGalleryContext.Provider value={value}>
      {children}
      {state && (
        <GalleryLightbox
          key={state.key}
          photos={state.photos}
          startIndex={state.index}
          onClose={() => setState(null)}
        />
      )}
    </PhotoGalleryContext.Provider>
  );
}