// Address keys for the "same address" finding (index.ts).

const norm = (value: string | null | undefined) =>
   (value ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

// "CIATER PERMAI BLOK D.3/17, 004/004, CIATER, ..." -> "ciater permai blok d 3 17|004/004". The street
// line plus RT/RW identifies a house on an Indonesian KTP; the later segments (kelurahan, kecamatan)
// are OCR-noisy and shared by thousands, so they're left out.
// A Philippine ID often starts with a part of the barangay that every town has ("Zone 5", "Purok 6",
// "Sitio Ilaya"). On its own that matched IDs 1,000 km apart ("Zone 5, Mercado, Hagonoy, Bulacan" vs
// "Zone 5, Moncado, Samal, Davao", 2026-12-03 — and three "Purok 6" borrowers in three provinces), so
// it only counts together with the barangay and town that follow it.
const GENERIC_UNIT = /^(zone|purok|sitio|phase|block|blk|brgy|barangay|district|area|lot)\s+\S+$/;

export const streetKey = (address: string | null) => {
   if (!address) return null;
   const parts = address.split(',').map((p) => p.trim());
   const street = norm(parts[0]);
   if (street.length < 6) return null;
   const rtRw = parts.slice(1, 3).find((p) => /^\d{1,3}\s*\/\s*\d{1,3}$/.test(p));
   if (rtRw) return `${street}|${rtRw.replace(/\s/g, '')}`;
   if (GENERIC_UNIT.test(street)) {
      const place = parts.slice(1, 3).map(norm).filter(Boolean);
      return place.length === 2 ? [street, ...place].join('|') : null;
   }
   return street;
};

