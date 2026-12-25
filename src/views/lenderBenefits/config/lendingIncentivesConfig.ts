export interface LendingIncentiveItem {
   id: string;
   title: string;
   titleHighlight?: string;
   description: string[];
   imageNote?: string;
   docsLink?: {
      href: string;
      label: string;
   };
   image: {
      src: string;
      alt: string;
   };
   imagePosition: 'left' | 'right';
}

export const lendingIncentivesData: LendingIncentiveItem[] = [
   {
      id: 'flexible-investment',
      title: 'Back real requests with USDC',
      description: [
         'Every request is settled in USDC, so terms stay simple.',
         'Borrowers choose the amount, the date and the reason. Moodeng fills in the amount to pay back.',
         'You read the reason, the date and the expected payback before you choose. Moodeng does not guarantee the payback.'
      ],
      image: {
         src: 'https://cdn.builder.io/api/v1/image/assets/e485b3dc4b924975b4554885e21242bb/0bf4df8912f6f18fac9049e4662857220316dc65da028b1a2fdf9e0c000ba7e6?width=800&format=webp',
         alt: ''
      },
      imagePosition: 'right'
   },
   {
      id: 'iou-tokens',
      title: 'Get tokens called:',
      titleHighlight: 'IOU',
      description: [
         'Get up to 25 IOU tokens for lending to first-time borrowers, plus 1 IOU token for every $1 lent!',
         'Lend to 2nd-time borrowers, get 20 IOU tokens, etc.',
         'Lend 5 times, be invited to the Moodeng Credit DAO.'
      ],
      imageNote: 'These show as IOU points for now. When the airdrop happens, those points help determine token rewards.',
      docsLink: {
         href: 'https://moodeng-credit.gitbook.io/moodeng-credit/strategy/iou-tokenomics-and-utility',
         label: 'Read IOU docs'
      },
      image: {
         src: 'https://cdn.builder.io/api/v1/image/assets/e485b3dc4b924975b4554885e21242bb/670ee6d330b0fb68d0f19039d4d0ea038713f28b20b19e78c3f5f1bf1f087761?width=800&format=webp',
         alt: 'IOU Tokens'
      },
      imagePosition: 'left'
   },
   {
      id: 'social-impact',
      title: 'Focused Social Impact',
      description: ['Your loan can help a worker in the Philippines pay for electricity, food, fare or stock for a sideline.'],
      image: {
         src: 'https://cdn.builder.io/api/v1/image/assets/e485b3dc4b924975b4554885e21242bb/4ba0049b45224958b9dda29c72308c4ad652b5ca345de5b2520d2e51d50221c8?width=800&format=webp',
         alt: 'Social Impact'
      },
      imagePosition: 'right'
   }
];
