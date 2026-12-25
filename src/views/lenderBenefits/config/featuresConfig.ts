export interface FeaturesConfigProps {
   title: string;
   description: string;
}

export const featuresConfig: FeaturesConfigProps[] = [
   {
      title: 'The name borrowers see',
      description:
         'Borrowers see your display name or your username. You can change your display name in your account. Moodeng may ask you to verify your ID, and wallet transactions are public on the blockchain.'
   },
   {
      title: 'You pick each request',
      description: 'You read the reason, the amount and the date, then you decide. Nothing is chosen for you.'
   },
   {
      title: 'Look before you lend',
      description: 'The request board is open. You can read the open requests before you fund anything.'
   },
   {
      title: 'Earlier loans are shown',
      description: "You can see the borrower's earlier Moodeng loans and how much they still owe."
   },
   {
      title: 'Late payments are shown too',
      description: 'If a borrower paid late, or never paid a loan back, you can see it on their Moodeng record before you fund.'
   },
   {
      title: 'Straight to the borrower',
      description: 'When you fund a request, your USDC goes from your wallet to the borrower.'
   }
];
