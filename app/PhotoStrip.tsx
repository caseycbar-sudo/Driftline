import { staticPhotoSource } from "./public-photo-sizes";

type Photo = { src: string; alt: string; caption?: string; credit?: string };

/** A row of four photos (swipeable on phones). */
export default function PhotoStrip({ photos, label }: { photos: Photo[]; label: string }) {
  return (
    <section className="dp-photo-strip" aria-label={label}>
      {photos.map((photo) => (
        <figure key={photo.src}>
          <img {...(staticPhotoSource(photo.src) ?? { src: photo.src })} sizes="auto, (max-width:760px) 72vw, 25vw" alt={photo.alt} loading="lazy" decoding="async" />
          {photo.caption ? <figcaption>{photo.caption}{photo.credit?<small className="photo-strip-credit">Photo inspiration · {photo.credit}</small>:null}</figcaption> : null}
        </figure>
      ))}
    </section>
  );
}
