import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

type Props = {
   userId: string | null | undefined;
   username: string | null | undefined;
   className?: string;
   /** The list this name sits on, so the person page can go back to it and step to the next person. */
   trail?: PersonLinkTrail;
};

/** A borrower's name that opens their page. Plain text, with no underline, when we don't know who they are. */
export default function BorrowerNameLink({ userId, username, className = '', trail }: Props) {
   const name = username ?? 'Unknown borrower';
   if (!userId) return <span className={className}>{name}</span>;
   return (
      <PersonLink userId={userId} trail={trail} className={`underline underline-offset-4 hover:decoration-2 ${className}`}>
         {name}
      </PersonLink>
   );
}
