import { answerIconSrc, type AnswerPicture } from '@/lib/intake/icons';

// sm = in a round chip, md = two answers side by side, lg = one answer a row. Narrow phones (360 px) get a smaller one,
// so a long Filipino word still fits beside it; side by side on the narrowest (320 px) the words need the whole button.
const SIZE = {
   sm: 'size-5',
   md: 'size-7 max-[374px]:size-5 max-[340px]:hidden',
   lg: 'size-8 max-[340px]:size-7'
} as const;

/**
 * The small picture in front of an answer. The answer's words say it all, so a screen reader skips it (alt=""). The
 * margin above and below lets it stand taller than the line of text without making the button taller.
 */
export default function AnswerIcon({ picture, size = 'md' }: { picture: AnswerPicture; size?: keyof typeof SIZE }) {
   const logo = picture.startsWith('/');
   return (
      <img
         alt=""
         className={`-my-1.5 shrink-0 select-none object-contain ${SIZE[size]} ${logo ? 'rounded-[8px]' : ''}`}
         decoding="async"
         draggable={false}
         height={32}
         src={answerIconSrc(picture)}
         width={32}
      />
   );
}
