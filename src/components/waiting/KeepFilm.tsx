import { useMemo } from 'react';

import HeroFilm from '@/components/waiting/HeroFilm';

// A loop of about 24 seconds, watched by people who come back: not always the same beginning.
const START_WITHIN_MS = 12_000;

/** Their papers are with us and nothing is asked of them: she keeps watch with a lantern (ConnectHero `film`). */
export default function KeepFilm() {
   const startMs = useMemo(() => Math.round(Math.random() * START_WITHIN_MS), []);
   return <HeroFilm film="keep" startMs={startMs} />;
}
