import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'is-usdc-legal-philippines',
   kind: 'lesson',
   title: 'Is USDC legal in the Philippines? What Bangko Sentral really says',
   seoTitle: 'Is USDC Legal in the Philippines? What BSP Says | Moodeng Credit',
   metaDescription:
      'What Bangko Sentral papers say about USDC and other virtual assets: legal tender, who needs permission, apps from abroad, and how to check a provider.',
   dek: 'We read the Bangko Sentral papers so you can see what they say, what they do not say, and how to check an app yourself.',
   category: 'Dollars and pesos',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   keywords: [
      'is usdc legal in the philippines',
      'is stablecoin legal philippines',
      'bsp registered crypto exchange list',
      'vasp list bsp',
      'legal ba ang crypto sa Pilipinas'
   ],
   quickAnswer: [
      'We read the Bangko Sentral papers listed at the end. **None of them bans a person from having USDC, and none of them mentions USDC by name.** So none of them says "USDC is legal" either.',
      'They do say that virtual assets are **not legal tender**, and that no country issues or guarantees them.',
      'The rules are written for **companies**. One that exchanges, moves or keeps virtual assets for customers needs a Certificate of Authority from Bangko Sentral.',
      'Be careful with apps from abroad. A January 2026 memo to the banks and e-wallets Bangko Sentral supervises says direct access by customers here to offshore providers is not allowed, unless the provider is registered with Bangko Sentral or the SEC.'
   ],
   sections: [
      {
         heading: 'What do the Bangko Sentral papers say?',
         blocks: [
            {
               type: 'p',
               text: 'Bangko Sentral ng Pilipinas (BSP) writes about **virtual assets**: digital units that people can trade or transfer online, and use to pay or invest. A June 2026 memo also names stablecoins as one type of coin. No paper says in words that USDC is a virtual asset. That is our reading of the definition, and the table below rests on it.'
            },
            {
               type: 'table',
               caption: 'What the papers say, as we read them in December 2026',
               head: ['Your question', 'What the paper says', 'Which paper'],
               rows: [
                  ['Is it official money?', 'No. Virtual assets do not have legal tender status.', 'Rulebook, Section 101-M'],
                  ['Does a government stand behind it?', 'No. No country issues or guarantees them.', 'Rulebook, Section 101-M'],
                  ['Who needs permission?', 'Companies that offer virtual asset services to others.', 'Rulebook, Sections 101-M and 161-M'],
                  [
                     'What about apps from abroad?',
                     'Direct access is not allowed, unless the app is registered with BSP or the SEC.',
                     'Memo M-2026-003'
                  ],
                  ['Is it insured?', 'No. PDIC deposit insurance does not cover it.', 'Virtual currency FAQ, about 2018']
               ]
            },
            {
               type: 'p',
               text: 'You may see Circular 1108 of 2021 named as the rule. Circular 1206, dated 23 December 2024, moved the rules for these companies into a new rulebook. The copy we used is marked 30 June 2026.'
            }
         ]
      },
      {
         heading: 'What does "not legal tender" mean for you?',
         blocks: [
            {
               type: 'p',
               text: 'Legal tender is the money a country names as its official money. The BSP FAQ says that kind of money is accepted for public and private debts. In the Philippines that is the peso, not USDC.'
            },
            {
               type: 'p',
               text: 'So plan as if your rent, tuition and groceries must be paid in pesos. If someone pays you in USDC, leave time to [change it into pesos](/learn/usdc-to-gcash) before a bill is due.'
            },
            {
               type: 'p',
               text: 'The FAQ does not describe this as a ban. It lists both benefits and risks, and mentions use for remittances.'
            }
         ]
      },
      {
         heading: 'Who needs permission from Bangko Sentral?',
         blocks: [
            { type: 'p', text: 'The company does, if it offers any of these services to other people:' },
            {
               type: 'ul',
               items: [
                  'changing virtual assets into pesos or other money, or back',
                  'swapping one virtual asset for another',
                  'transferring virtual assets',
                  'keeping virtual assets safe, or holding the keys that control them'
               ]
            },
            {
               type: 'p',
               text: 'The rulebook calls this company a **Virtual Asset Service Provider**, or VASP. Section 161-M says its rules do not cover entities that act only for themselves and do not run this as a business for others.'
            },
            {
               type: 'p',
               text: 'If you plan to change USDC for neighbors or officemates, ask BSP or a lawyer before you start.'
            }
         ]
      },
      {
         heading: 'Can you use a crypto app from another country?',
         blocks: [
            {
               type: 'p',
               text: 'Check first if it is registered here. Memorandum M-2026-003, dated 30 January 2026, is addressed to the banks, e-wallets and other institutions BSP supervises. It tells them to deal only with authorized providers.'
            },
            {
               type: 'p',
               text: 'It also has one line about customers. Direct access by retail customers living in the Philippines to offshore providers **"is not allowed"**, unless the provider is registered with BSP or the SEC. For the SEC, the memo means a crypto-asset service provider that the SEC has registered and authorized. A paper that only shows the company exists is not the same thing. A licence in the provider\'s own country does not change that.'
            },
            {
               type: 'p',
               text: 'The memo does not say what happens to a customer who already has such an account. But on 8 May 2026 BSP warned the public not to deal with unauthorized providers. It said you could lose your money, have nowhere to complain, and lose access when the government acts against the provider. If you have money in such an app, do not add more. The last section says where to report the provider. Your bank or e-wallet may also limit large transfers to unknown exchanges abroad. The memo gives that as an example of a control.'
            }
         ]
      },
      {
         heading: 'How do you check a provider yourself?',
         blocks: [
            {
               type: 'steps',
               items: [
                  {
                     title: 'Find the company name, not only the app name',
                     text: "Look in the app's terms or help pages. The company can have a different name from the app, and an app can use another company for its crypto part."
                  },
                  {
                     title: 'Search the name in the BSP Verifier',
                     text: 'Open the [BSP Verifier](https://www.bsp.gov.ph/SitePages/FinancialStability/BSPVerifier.aspx) and choose the VASP group.'
                  },
                  {
                     title: 'Open the full list too',
                     text: 'BSP prints a [list of VASPs](https://www.bsp.gov.ph/Lists/Directories/Attachments/19/VASP.pdf) with a date on top. The copy we read is dated 15 July 2026. It has six active companies that are not banks, two active banks, and one company marked as not operating.'
                  },
                  {
                     title: 'Question a "newly licensed" claim',
                     text: 'In August 2025, BSP said its pause on new VASP licences would continue from 1 September 2025, subject to review. We found no later paper that ends it. If a company says it just got one, look for its name on the list.'
                  }
               ]
            },
            {
               type: 'p',
               text: 'We do not copy the names here, because the list can change.'
            },
            {
               type: 'callout',
               tone: 'note',
               title: 'What the Verifier cannot tell you',
               text: 'BSP says the Verifier does not guarantee that a company is safe. It also says a missing name does not automatically mean a scam. The company may be new, renamed, or under another office such as the SEC. Treat a missing name as a reason to stop and ask.'
            }
         ]
      },
      {
         heading: 'What must a registered provider tell you?',
         blocks: [
            { type: 'p', text: 'Section 161-M works well as a list of questions for any app. Under it, a provider has to:' },
            {
               type: 'ul',
               items: [
                  'explain the actual fees and charges, including the ones for withdrawals',
                  'explain the main risks before your first transaction',
                  'say if it keeps the coins for you, or if guarding them is fully your job',
                  'explain who carries the loss after a security breach, a system failure or a human error',
                  'have a way to receive and settle complaints'
               ]
            },
            {
               type: 'p',
               text: 'The June 2026 memo adds a useful warning. A provider must suspend or remove a coin in some cases, for example when a coin breaks its peg or lacks reserves. So the coins you see in an app today can change.'
            }
         ]
      },
      {
         heading: 'What will the rules not do for you?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**They will not bring back a wrong transfer.** The BSP FAQ calls these transactions immediate and irreversible. See [what to do after sending on the wrong network](/learn/sent-usdc-wrong-network).',
                  '**They will not pay you if a provider closes.** Virtual currencies are not deposits, so there is no PDIC claim.',
                  '**They will not guard your phone.** BSP says users should take full responsibility for their own wallets and transactions.'
               ]
            },
            {
               type: 'p',
               text: 'In December 2017, BSP told the public to keep only as much virtual currency as their transactions need. Our page on [what USDC is](/learn/what-is-usdc) explains what can go wrong.'
            }
         ]
      },
      {
         heading: 'Where can you complain about a provider?',
         blocks: [
            {
               type: 'ol',
               items: [
                  '**The provider first.** Use its official support, ask for a case number, and keep screenshots.',
                  '**Then BSP, if BSP supervises that provider.** Chat with BOB, the robot on the BSP website or its official Facebook page, until you get a reference number. No access to BOB? Email the complaint form and proof of your first complaint to consumeraffairs@bsp.gov.ph. BSP does not need your PIN or password.',
                  '**If the provider has no BSP authority, report it to BSP by email.** Write to BSPMail@bsp.gov.ph, with a copy to TRISD@bsp.gov.ph.',
                  '**For a scam, the police side.** BSP points victims to the PNP, the NBI, or the Cybercrime Investigation and Coordinating Center (hotline 1326).'
               ]
            },
            {
               type: 'p',
               text: 'This page does not cover tax, contracts or SEC rules. We cover the topic because a funded Moodeng Credit loan arrives as USDC.'
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'Is it legal to be paid in USDC by a client abroad?',
         answer:
            'The Bangko Sentral papers we read do not answer that. They set rules for providers. Keep your contract and invoices, and ask the BIR or a tax professional about tax. We cover the practical side in [getting paid in USDC](/blogs/get-paid-in-usdc-freelancer-philippines).'
      },
      {
         question: 'Is GCrypto on the Bangko Sentral list?',
         answer:
            'The list goes by company, and GCrypto is a product inside GCash. Our [USDC to GCash guide](/learn/usdc-to-gcash) says which company GCash names as the one behind GCrypto. Search that name in the BSP Verifier.'
      },
      {
         question: 'Does Bangko Sentral recommend USDC?',
         answer:
            'No. Its older FAQ says it does not endorse virtual currencies as a currency or as an investment, and asks people to deal only with registered exchanges.'
      },
      {
         question: 'Why does a crypto app ask for my ID and for details of the other person?',
         answer:
            'Providers must check who their customers are. For transfers of ₱50,000 or more, they must also collect the names and account details of the sender and the receiver.'
      },
      {
         question: 'Is USDC the same as the pesos in my e-wallet?',
         answer:
            'No. Bangko Sentral describes e-money as a digital form of official money, such as the peso. It treats virtual assets as something different. One app can show both, so check which balance you are looking at.'
      }
   ],
   sources: [
      {
         label: 'BSP, Manual of Regulations for Non-Bank Financial Institutions, M-Regulations (Sections 101-M and 161-M), updated as of 30 June 2026',
         href: 'https://www.bsp.gov.ph/Regulations/MORNBFI/202606_MORNBFI/M%20Regulations.pdf'
      },
      {
         label: 'BSP Circular No. 1206, series of 2024, consolidated rules for money service businesses',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2024/1206.pdf'
      },
      {
         label: 'BSP Memorandum M-2026-003, 30 January 2026, on dealing with virtual asset service providers',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2026/M-2026-003.pdf'
      },
      {
         label: 'BSP Memorandum M-2026-023, June 2026, coin and token listing guidelines',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2026/M-2026-023.pdf'
      },
      {
         label: 'BSP Memorandum M-2025-031, August 2025, on the pause in new VASP licences',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2025/M-2025-031.pdf'
      },
      {
         label: 'BSP, List of Virtual Asset Service Providers as of 15 July 2026',
         href: 'https://www.bsp.gov.ph/Lists/Directories/Attachments/19/VASP.pdf'
      },
      { label: 'BSP Verifier', href: 'https://www.bsp.gov.ph/SitePages/FinancialStability/BSPVerifier.aspx' },
      {
         label: 'BSP, public warning against unauthorized virtual asset service providers, 8 May 2026',
         href: 'https://www.bsp.gov.ph/SitePages/MediaAndResearch/MediaDisp.aspx?ItemId=7900'
      },
      {
         label: 'BSP, FAQs on the Guidelines for Virtual Asset Service Providers (written for Circular No. 1108, 2021)',
         href: 'https://www.bsp.gov.ph/Media_and_Research/Primers%20Faqs/FAQs_VASP.pdf'
      },
      {
         label: 'BSP, FAQs on Virtual Currencies (about 2018), on legal tender, risks and PDIC',
         href: 'https://www.bsp.gov.ph/Media_and_Research/Primers%20Faqs/VC.pdf'
      },
      {
         label: 'BSP, How to file a complaint against a BSP-supervised institution, September 2025',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/How-to-file-a-complaint-with-BSP-CAM-Sep2025.pdf'
      }
   ],
   related: [
      '/learn/what-is-usdc',
      '/learn/usdc-to-gcash',
      '/learn/usdc-base-ethereum-solana-which-network',
      '/blogs/get-paid-in-usdc-freelancer-philippines',
      '/learn/otp-sim-phishing-scams'
   ]
});
