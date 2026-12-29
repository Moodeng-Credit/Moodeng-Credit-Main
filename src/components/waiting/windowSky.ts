type Sky = {
   part: 'dawn' | 'day' | 'dusk' | 'night';
   from: string;
   to: string;
   /** The sun or the moon: how far along the window (0 to 1), how far down in percent, its colour. */
   light: { along: number; top: number; color: string };
};

/** The sky of the hour on their own phone: the day goes on while we work. Pure. */
export function windowSky(hour: number): Sky {
   if (hour >= 5 && hour < 7) return { part: 'dawn', from: '#ffd9c2', to: '#cfe0ff', light: { along: 0.05, top: 56, color: '#ffd36b' } };
   if (hour >= 7 && hour < 17) {
      const along = (hour - 7) / 10;
      // Low in the morning, high at noon, low again.
      const top = Math.round(40 - 30 * Math.sin(Math.PI * along));
      return { part: 'day', from: '#bfe0ff', to: '#eaf6ff', light: { along, top, color: '#ffd36b' } };
   }
   if (hour >= 17 && hour < 19) return { part: 'dusk', from: '#ffb38a', to: '#8f7fd6', light: { along: 0.95, top: 56, color: '#ffd36b' } };
   const along = ((hour + 5) % 24) / 10;
   return {
      part: 'night',
      from: '#2b2350',
      to: '#151028',
      light: { along, top: Math.round(40 - 28 * Math.sin(Math.PI * along)), color: '#f6efcf' }
   };
}
