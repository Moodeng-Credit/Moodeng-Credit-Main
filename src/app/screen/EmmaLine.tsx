// Emma's face and one line from her (owner, 2027-01-01). We ask people for their face and their papers, and
// between sign-up and the last question they never saw one of ours: 22 of 82 stopped at the first video.
// Her real photo (the one on the public pages), small and round, beside one whole sentence. No box around it.
export default function EmmaLine({ children }: { children: string }) {
   return (
      <figure className="flex items-center gap-3">
         <img
            alt="Emma, co-founder of Moodeng Credit"
            className="size-11 shrink-0 rounded-full object-cover"
            decoding="async"
            height={44}
            src="/team/emma-112.webp"
            width={44}
         />
         <figcaption className="min-w-0 text-[15px] leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]">{children}</figcaption>
      </figure>
   );
}
