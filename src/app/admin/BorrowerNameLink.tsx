import { Link } from 'react-router-dom';

type Props = { userId: string | null | undefined; username: string | null | undefined; className?: string };

/** A borrower's name that opens their page. Plain text, with no underline, when we don't know who they are. */
export default function BorrowerNameLink({ userId, username, className = '' }: Props) {
   const name = username ?? 'Unknown borrower';
   if (!userId) return <span className={className}>{name}</span>;
   return (
      <Link
         to={`/admin/user/${userId}`}
         title="Open everything about this person"
         className={`underline underline-offset-4 hover:decoration-2 ${className}`}
      >
         {name}
      </Link>
   );
}
