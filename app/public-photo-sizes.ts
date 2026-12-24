/** Intrinsic dimensions of the existing static WebPs used in public photo strips.
 * Keep both variants' actual widths here: a srcset width is a pixel measurement,
 * not the intended display width. This deliberately does not size dynamic uploads.
 */
type ImageDimensions = readonly [width: number, height: number];
type PhotoDimensions = readonly [original: ImageDimensions, small: ImageDimensions];

export const STATIC_PHOTO_DIMENSIONS: Readonly<Record<string, PhotoDimensions>> = {
  "/cookbook/look/salmon-shrimp-spread.webp": [[1400, 1400], [720, 720]],
  "/cookbook/look/stacked-week.webp": [[1400, 1004], [720, 516]],
  "/cookbook/look/chicken-potatoes-broccoli.webp": [[1400, 1400], [720, 720]],
  "/cookbook/look/lentil-bowls.webp": [[1400, 1120], [720, 576]],
  "/cookbook/look/steak-bites.webp": [[1400, 1400], [720, 720]],
  "/cookbook/look/salmon-glass.webp": [[1400, 933], [720, 480]],
  "/cookbook/look/wild-rice-trays.webp": [[933, 1400], [720, 1080]],
  "/cookbook/look/turkey-rice-green-beans.webp": [[1400, 1400], [720, 720]],
  "/cookbook/look/chicken-plate-box.webp": [[1400, 950], [720, 489]],
  "/gallery/scallops.webp": [[1400, 1050], [640, 480]],
  "/gallery/salmon.webp": [[1400, 1050], [640, 480]],
  "/gallery/dessert.webp": [[1050, 1400], [640, 853]],
  "/gallery/shortrib.webp": [[1050, 1400], [640, 853]],
  "/gallery/salad-prep.webp": [[1400, 1050], [640, 480]],
  "/cookbook/pc/roasted-beet-and-citrus-salad-with-goat-cheese-and-hazelnuts-photo.webp": [[1400, 933], [640, 427]],
};

export function staticPhotoSource(src: string) {
  const dimensions = STATIC_PHOTO_DIMENSIONS[src];
  if (!dimensions) return undefined;
  const [[width, height], [smallWidth]] = dimensions;
  const small = src.replace(/\.webp$/, "-sm.webp");
  return { src: small, srcSet: `${small} ${smallWidth}w, ${src} ${width}w`, width, height };
}
