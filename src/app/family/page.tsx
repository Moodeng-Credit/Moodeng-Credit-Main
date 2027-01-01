import { Navigate, useNavigate } from 'react-router-dom';

import FamilyPeopleStep, { useFamilyPeople } from '@/components/aboutYou/FamilyPeopleStep';
import Loading from '@/components/Loading';

/**
 * moodeng.app/family: the "Your family" card by itself, for someone who filled in the loan form before it was there, or who
 * wants to correct an answer (it opens with what they said). Switched off, or no connection: their dashboard.
 */
export default function MyFamilyPage() {
   const navigate = useNavigate();
   const card = useFamilyPeople(true);
   if (!card.ready) return <Loading />;
   if (!card.on) return <Navigate replace to="/dashboard" />;
   return <FamilyPeopleStep onDone={() => navigate('/dashboard', { replace: true })} state={card} />;
}
