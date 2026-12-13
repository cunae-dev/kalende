// Icône personnalisée d'un abonnement (#52) : taille maximale et reconnaissance du format.

export const DEFAULT_ICON_MAX_BYTES = 1_048_576;
// Plafond du réglage : chaque envoi est gardé en mémoire puis en base.
const ICON_MAX_BYTES_CEILING = 10 * DEFAULT_ICON_MAX_BYTES;

export const ICON_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const;
export type IconType = (typeof ICON_TYPES)[number];

/** Lit KALENDE_ICON_MAX_BYTES : entier en octets, 1 Mo par défaut. */
export function parseIconMaxBytes(value: string | undefined): number {
  const raw = (value ?? '').trim();
  if (raw === '') return DEFAULT_ICON_MAX_BYTES;
  const bytes = Number(raw);
  if (!/^\d+$/.test(raw) || bytes < 1 || bytes > ICON_MAX_BYTES_CEILING) {
    throw new Error(
      `KALENDE_ICON_MAX_BYTES=${raw} refusé : un nombre entier d'octets, de 1 à ${ICON_MAX_BYTES_CEILING}.`,
    );
  }
  return bytes;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const AVIF_BRANDS = new Set(['avif', 'avis']);

const ascii = (data: Buffer, from: number) => data.toString('latin1', from, from + 4);

/**
 * Boîte `ftyp` ISO : taille (4 octets), « ftyp », marque principale, version, marques compatibles.
 * HEIC a la même structure : seule la marque avif ou avis désigne un AVIF.
 */
function isAvif(data: Buffer): boolean {
  if (data.length < 16 || ascii(data, 4) !== 'ftyp') return false;
  const size = data.readUInt32BE(0);
  if (size < 16 || size > data.length) return false;
  if (AVIF_BRANDS.has(ascii(data, 8))) return true;
  for (let offset = 16; offset + 4 <= size; offset += 4) {
    if (AVIF_BRANDS.has(ascii(data, offset))) return true;
  }
  return false;
}

/** Format reconnu sur les premiers octets ; null sinon (SVG compris). L'image n'est pas décodée. */
export function detectIconType(data: Buffer): IconType | null {
  if (data.subarray(0, PNG.length).equals(PNG)) return 'image/png';
  if (data.subarray(0, JPEG.length).equals(JPEG)) return 'image/jpeg';
  if (data.length >= 12 && ascii(data, 0) === 'RIFF' && ascii(data, 8) === 'WEBP') return 'image/webp';
  return isAvif(data) ? 'image/avif' : null;
}
