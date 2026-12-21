// What a pre-screening shows of the person's face, for the hosts before a call (admin-call-approvals
// `faces`): the intro video, then the photos they took. Someone who TYPED the intro has no video, so the
// page asks for one selfie and keeps its path as `photo` on the `intro` answer (migration
// 20261128180000) — that selfie goes first, so it becomes the face on the calls list.

export type ScreenFaceMedia = { clip: string | null; photos: { label: string; path: string }[] };

/** Job photos kept per person (the selfie is on top of these). */
const MAX_PHOTOS = 6;

/** `pre_screenings.answers` → the intro clip + labelled photo paths, selfie first. Pure. */
export function screenFaceMedia(answers: unknown): ScreenFaceMedia {
   const entry: ScreenFaceMedia = { clip: null, photos: [] };
   let selfie: string | null = null;
   for (const raw of Array.isArray(answers) ? answers : []) {
      if (!raw || typeof raw !== 'object') continue;
      const a = raw as Record<string, unknown>;
      const q = typeof a.q === 'string' ? a.q : '';
      if (q === 'intro' && typeof a.video === 'string' && a.video) entry.clip = a.video;
      if (typeof a.photo !== 'string' || !a.photo) continue;
      if (q === 'intro') selfie = a.photo;
      else if (entry.photos.length < MAX_PHOTOS) entry.photos.push({ label: q.startsWith('job') ? 'Job photo' : 'Photo', path: a.photo });
   }
   if (selfie) entry.photos.unshift({ label: 'Selfie', path: selfie });
   return entry;
}
