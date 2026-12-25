import { defineArticle } from '@/content/types';

export default defineArticle({
   slug: 'otp-sim-phishing-scams',
   kind: 'lesson',
   title: 'OTP, SIM and phishing scams: what to do in the first hour',
   seoTitle: 'GCash OTP, SIM and Phishing Scams: First Hour | Moodeng Credit',
   metaDescription:
      'Na-scam sa GCash or your bank? A first-hour plan for OTP, SIM swap and phishing scams in the Philippines, plus the 2026 rules that help you spot a fake.',
   dek: 'If money is leaving your account now, skip to the first-hour plan. If not, five minutes here can save your next sweldo.',
   category: 'Staying safe',
   audience: 'Everyone',
   publishedAt: '2026-12-25',
   updatedAt: '2026-12-25',
   readMinutes: 7,
   image: '/hippos/hippo-friendly-lock.png',
   imageAlt: 'Moodeng the hippo sitting and holding a purple padlock',
   keywords: [
      'gcash otp scam',
      'na-scam sa GCash ano gagawin',
      'sim swap scam philippines',
      'may nag text na GCash verify account',
      'phishing scam first steps'
   ],
   quickAnswer: [
      '**Money just left? Lock the account, then report to the bank or e-wallet it left from.** Ask them to hold the funds and give you a case reference number. Then call 1326.',
      '**Lost your signal for no reason?** Call your network from another phone. Someone may have moved your number to a new SIM. Do this first, before anything else.',
      '**Never share a one-time code (OTP), your MPIN or your screen,** even with someone who says they are from the bank, GCash or the government.',
      '**Do not tap login links in a text.** Open the app yourself.'
   ],
   sections: [
      {
         heading: 'What should you do in the first hour?',
         blocks: [
            {
               type: 'p',
               text: 'Do these in order. First stop the next transfer, then try to catch the last one.'
            },
            {
               type: 'steps',
               items: [
                  {
                     title: 'Minutes 0 to 5: lock the account',
                     text: 'If your signal died for no reason, use another phone to call your network now and ask it to block the SIM. If someone is with you, let them make that call while you do the rest. Then open the app yourself and lock the account. Take a screenshot of the transfer only if it is already on your screen, because locking can log you out. The details should also be in your history, texts or email. BSP rules call the lock a "kill switch", and apps that send money between banks must offer one. In GCash it is **Lock My Account**, in the Security Center. If you cannot open the app, go to the next step at once. If you installed something from a link, turn off data and Wi-Fi on that phone and use another one.'
                  },
                  {
                     title: 'Minutes 5 to 15: report to the sending side',
                     text: 'Contact the bank or e-wallet the money **left from**, through its 24/7 fraud channel. Say "I am reporting a scam transfer, please hold the funds". Get the case reference number. For GCash, call 2882 or chat with Gigi at help.gcash.com.'
                  },
                  {
                     title: 'Minutes 15 to 25: save your number, if you have not done it yet',
                     text: 'If your SIM is lost, stolen or suddenly dead, call your network and ask it to block your number\'s SIM right away. Under the SIM Registration Act, it must deactivate the SIM within 24 hours of your report.'
                  },
                  {
                     title: 'Minutes 25 to 40: change what they know',
                     text: 'From a safe phone, change your email password first, because it can reset the others. Then change your PINs, and log out devices you do not know.'
                  },
                  {
                     title: 'Minutes 40 to 60: call 1326 and save the proof',
                     text: 'Hotline 1326 is the government\'s free anti-scam line, open 24 hours. You can also use the eReport feature in the eGovPH app. Screenshot the chat and the profile before the scammer deletes them.'
                  }
               ]
            }
         ]
      },
      {
         heading: 'What details will they ask you for?',
         blocks: [
            {
               type: 'p',
               text: 'Write these in one note, so you do not search for them on every call. The values are only an example.'
            },
            {
               type: 'table',
               caption: 'Example note for a ₱6,200 loss',
               head: ['Detail', 'Example'],
               rows: [
                  ['Reference number', 'From the receipt or transaction history'],
                  ['Amount', '₱6,200'],
                  ['Date and time', '28 December, 8:10 p.m.'],
                  ['Sent from', 'My e-wallet, number ending 0000'],
                  ['Sent to', 'Name, account number, bank or e-wallet shown'],
                  ['What happened', 'I typed my code on a page that came by text'],
                  ['Case reference number', 'Write it here after the first call']
               ]
            }
         ]
      },
      {
         heading: 'What happens in the days after?',
         blocks: [
            {
               type: 'p',
               text: 'You have about five days to back up your story. As of December 2026, BSP rules let the banks and e-wallets involved hold disputed money for up to 5 calendar days at first. In that time, send a sworn complaint, an affidavit or a police report. With good proof, the hold can grow to 30 days in total while they check.'
            },
            {
               type: 'ul',
               items: [
                  '**Police report:** go to the nearest station and ask for a copy to send your bank or e-wallet. You can also alert the PNP Anti-Cybercrime Group at acg@pnp.gov.ph, but your own email is not a police report.',
                  '**Unhappy with the answer?** Complain to your provider first, then go to the BSP through the BOB chatbot on bsp.gov.ph or consumeraffairs@bsp.gov.ph.',
                  '**Someone offers to recover your money for a fee?** That is [a second scam](/learn/loan-processing-fee-scam).'
               ]
            },
            {
               type: 'p',
               text: 'None of this promises a refund. If the money was already cashed out, there is nothing left to hold, but the banks and e-wallets involved must still trace it.'
            }
         ]
      },
      {
         heading: 'How do the three tricks work?',
         blocks: [
            { type: 'h3', text: 'The fake message' },
            {
               type: 'p',
               text: 'A text says your account will be closed or your points expire today. The link opens a page that looks real and asks for your MPIN and code. The sender name can be faked, so the text may sit **in the same thread as real messages** from your bank or GCash.'
            },
            { type: 'h3', text: 'The stolen number' },
            {
               type: 'p',
               text: 'This is SIM swap. The scammer collects your details, then asks your network for a replacement SIM in your name. Your own SIM stops working, and your codes go to them. Some pretend to be from the network and offer an "upgrade" or a promo.'
            },
            { type: 'h3', text: 'The helpful caller' },
            {
               type: 'p',
               text: 'Nothing is hacked. You are talked into reading out a code, or into sharing your screen on a video call. In February 2026, SunStar reported a version where fake National ID staff move you to Google Meet and capture your codes from the shared screen.'
            }
         ]
      },
      {
         heading: 'Which 2026 rules help you spot a fake?',
         blocks: [
            {
               type: 'p',
               text: 'Banks and e-wallets have changed how they talk to you and how they approve transfers. That makes some fakes easier to see.'
            },
            {
               type: 'table',
               head: ['If a message does this', 'What you should know'],
               rows: [
                  [
                     'Sends a link or QR code to log in or verify',
                     'BSP rules do not allow this unless you asked for it. Treat it as fake.'
                  ],
                  [
                     'Asks you to read out a text code for a big transfer',
                     'No real staff will ask for it. Large banks and e-wallets also had to stop using text and email codes for high-risk transactions by 25 June 2026, as reported by GMA News. Lower-risk ones may still use a text code.'
                  ],
                  ['Asks for the code or pop-up inside your app', 'Codes are moving into the apps. They are still for you alone.'],
                  ['Says you need to "cancel" a transfer with your MPIN', 'Your MPIN approves things. Nobody needs it to stop one.']
               ]
            }
         ]
      },
      {
         heading: 'Which versions target borrowers and freelancers?',
         blocks: [
            {
               type: 'ul',
               items: [
                  '**The loan agent who needs a code.** "Send the OTP so we can release your loan." A lender can send you money with only your account name and number. Before you send any ID, [check the lender with the SEC](/learn/check-lending-app-sec-registered).',
                  '**The fake support page.** You post a complaint on Facebook and "customer service" messages you first. Find support inside the app. If they use our name, see [how to check it is really Moodeng Credit](/learn/how-to-check-it-is-really-moodeng-credit).',
                  '**The client who paid too much.** They show a screenshot and ask you to return the extra. Check your real balance first, and send nothing back from a screenshot.',
                  '**The easy side job.** "Rent" your e-wallet or bank account for a weekly fee.'
               ]
            },
            {
               type: 'callout',
               tone: 'warning',
               title: 'Never lend, rent or sell your account',
               text: 'Under Republic Act 12010, letting others use your account to move scam money is a crime called money muling. The penalty is 6 to 8 years in prison, a fine of ₱100,000 to ₱500,000, or both. Selling an account is also an offense by itself.'
            }
         ]
      },
      {
         heading: 'How do you make your account harder to steal?',
         blocks: [
            { type: 'p', text: 'Ten minutes tonight is enough. Open your bank or e-wallet app and go through this list.' },
            {
               type: 'ul',
               items: [
                  '**Lower your daily transfer limit** to what you really use. Raise it only on the day you need more.',
                  '**Turn on "money lock"** if your app has it, so part of your sweldo cannot be sent out.',
                  '**Find the kill switch now,** before you need it.',
                  '**Remove old phones and linked shops** that you no longer use.',
                  '**Use a different PIN** for each app, and never your birthday.',
                  '**Make one family rule:** nobody shares a code, even if the caller is crying or in a hurry.'
               ]
            },
            { type: 'p', text: 'This is for learning. It is not financial or legal advice.' }
         ]
      }
   ],
   faq: [
      {
         question: 'I clicked the link but typed nothing. Am I safe?',
         answer:
            'Most likely, because the danger usually starts when you type details or install something. Close the page, delete any file it downloaded, change your PIN inside the real app and watch your account for a few days.'
      },
      {
         question: 'Can GCash or my bank return the money?',
         answer:
            'Sometimes. It depends on whether the money was still there to hold and what the check finds. The law also makes a provider answer for the loss if its own protections were not good enough.'
      },
      {
         question: 'I sent money to the wrong number. Is that the same process?',
         answer:
            'No. The hold for scam transfers does not cover typing mistakes. Report it to your provider as a wrong transfer.'
      },
      {
         question: 'Someone used my ID to get a loan. What now?',
         answer:
            'Write to the lender the same day. Say you did not take the loan and ask for the loan papers. Make a police report, report it to 1326, and [get your credit report](/learn/how-to-get-cic-credit-report) to see if other loans are listed under your name.'
      },
      {
         question: 'Can I report a scammer just to freeze his account?',
         answer:
            'Only if your report is true. A false report made in bad faith to hold someone\'s money is a crime under Republic Act 12010, with one to five years in prison, a fine, or both.'
      }
   ],
   sources: [
      {
         label: 'BSP Circular 1215, series of 2025, temporary holding of disputed funds',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2025/1215.pdf'
      },
      {
         label: 'BSP Circular 1213, series of 2025, kill switch, money lock and no clickable links',
         href: 'https://www.bsp.gov.ph/Regulations/Issuances/2025/1213.pdf'
      },
      {
         label: 'Republic Act 12010, Anti-Financial Account Scamming Act',
         href: 'https://lawphil.net/statutes/repacts/ra2024/ra_12010_2024.html'
      },
      { label: 'Republic Act 11934, SIM Registration Act', href: 'https://lawphil.net/statutes/repacts/ra2022/ra_11934_2022.html' },
      {
         label: 'Bangko Sentral ng Pilipinas, Protect Yourself From Fraud and Scam (booklet, SIM card fraud)',
         href: 'https://www.bsp.gov.ph/Inclusive%20Finance/Tools/Protect_yourself_from_Fraud_and_Scam.pdf'
      },
      {
         label: 'Bangko Sentral ng Pilipinas, consumer assistance channels',
         href: 'https://www.bsp.gov.ph/Pages/InclusiveFinance/ConsumerAssistanceChannelsChatbot.aspx'
      },
      {
         label: 'GMA News, no more text and email codes for high-risk transactions from June 25, 2026',
         href: 'https://www.gmanetwork.com/news/money/economy/992561/no-more-sms-email-otps-for-high-risk-financial-transactions-starting-june-25/story/'
      },
      {
         label: 'GMA News, GCash to roll out in-app codes from June 22, 2026',
         href: 'https://www.gmanetwork.com/news/money/companies/990983/gcash-to-roll-out-in-app-otps-starting-june-22-2026/story/'
      },
      {
         label: 'InsiderPH, GCash Security Center with Lock My Account and Money Lock, August 2026',
         href: 'https://insiderph.com/gcash-activates-security-center-to-enhance-account-safety'
      },
      {
         label: 'GMA News, BSP warns public anew against text hijacking',
         href: 'https://www.gmanetwork.com/news/money/personalfinance/966126/bsp-warns-public-anew-against-text-hijacking/story'
      },
      {
         label: 'Inquirer Technology, what the SMS spoofing scam is and how to report to GCash',
         href: 'https://technology.inquirer.net/?p=139503'
      },
      {
         label: 'SunStar Davao, new scams posing as government and legit groups, February 2026',
         href: 'https://www.sunstar.com.ph/davao/business/gcash-warns-of-new-scams-posing-as-govt-legit-groups'
      },
      {
         label: 'Inquirer Technology, report cybercrimes to hotline 1326',
         href: 'https://technology.inquirer.net/138441/report-cybercrimes-to-iarc-hotline-1326-not-on-social-media-cicc'
      },
      {
         label: 'PhilSTAR Life, how hotline 1326 and the eGovPH eReport work',
         href: 'https://philstarlife.com/news-and-views/427693-how-hotline-1326-and-egovph-s-e-report'
      }
   ],
   related: [
      '/learn/loan-processing-fee-scam',
      '/learn/check-lending-app-sec-registered',
      '/learn/how-to-check-it-is-really-moodeng-credit',
      '/learn/how-to-get-cic-credit-report',
      '/learn/first-savings-account-what-to-check'
   ]
});
