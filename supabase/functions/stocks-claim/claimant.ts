export type Claimant = { id: string; provider: string; name: string; guest: boolean };
type SignedIn = {
   id: string;
   is_anonymous?: boolean;
   user_metadata?: Record<string, unknown>;
   app_metadata?: Record<string, unknown>;
};

/** Who is claiming. The provider comes from what the server saved; the name is the person's own text. */
export const claimantOf = (user: SignedIn): Claimant => {
   const own = user.user_metadata ?? {};
   const saved = user.app_metadata ?? {};
   const guest = user.is_anonymous === true;
   const provider = guest
      ? 'guest'
      : saved.tiktok_open_id
        ? 'tiktok'
        : saved.line_id
          ? 'line'
          : saved.telegram_id
            ? 'telegram'
            : String(saved.provider ?? 'email').slice(0, 20);
   return { id: user.id, provider, guest, name: String(own.name ?? own.full_name ?? own.display_name ?? '').slice(0, 100) };
};

/** A name as plain text in a Discord post: no formatting, no links. */
export const plainName = (name: string): string =>
   name
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/:\/\//g, ':\u200b//')
      .replace(/[\\[\]()*_`~|<>#]/g, '\\$&');
