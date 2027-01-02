// Statement step ("your last 30 days", spec 3.11 update): every string the cards show, from the design's
// STRINGS.md (statement-cards, 2026-11-30, 212 keys). English + Taglish.
// TAGLISH: a DRAFT that needs a native check before it is called final (STATEMENT_TAGLISH_STATUS).
// Bold where the copy says **x**; {x} is filled in (fill() from the interview cards).
import type { ILang } from '@/lib/intake/interview';
import { ORIGINALS_NOTE } from '@/lib/originalsOnly';

export const STATEMENT_TAGLISH_STATUS = 'needs native check';

export const STATEMENT_STRINGS = {
   who: { en: 'Moodeng', fil: 'Moodeng' },
   next: { en: 'Next', fil: 'Susunod' },
   cont: { en: 'Continue', fil: 'Tuloy' },
   okay: { en: 'Okay', fil: 'Okay' },
   type_it: { en: 'Type it instead', fil: 'I-type na lang' },
   type_ph: { en: 'Type here', fil: 'I-type dito' },
   by_video: { en: 'Answer by video', fil: 'Sagutin sa video' },
   example: { en: 'Example', fil: 'Halimbawa' },
   k_30: { en: 'Your last 30 days', fil: 'Huling 30 araw mo' },
   a_why: { en: 'This helps us say yes faster. Everyone does this.', fil: 'Para mas mabilis kaming maka-oo. Ginagawa ito ng lahat.' },
   a_q: { en: 'Show me your money in and out, last **30** days.', fil: 'Ipakita ang pera mong pumasok at lumabas sa huling **30** araw.' },
   // One line each on a 360 px phone since 2026-12-16: the picture above them needs the room (the links must not end
   // up under the button). "This month and last month is fine" went: the question already says the last 30 days.
   a_n1: { en: 'From GCash, Maya, your bank or pay app', fil: 'Mula sa GCash, Maya, bangko o pay app' },
   // 2026-12-21 (George, file first; Taglish needs the native check): was "A statement PDF or screenshots".
   // 2026-12-23 (George): a bank with no file for this month yet. Was "Best: the statement file (PDF)".
   a_n2: { en: 'Best: a PDF. Last month’s is fine', fil: 'Mas maganda: PDF. Okay ang last month' },
   // NEW 2026-12-21: the first card's gold goes to the steps; this link is for those who already have it.
   a_have: { en: 'I already have it', fil: 'Meron na ako' },
   // NEW 2026-12-15 (not in the design's STRINGS.md; Taglish needs the native check): a quiet account still helps.
   a_n4: { en: 'Don’t use it much? It still helps us', fil: 'Bihira gamitin? Nakakatulong pa rin' },
   // NEW 2026-12-16 (Taglish needs the native check): the drawn "this, not that" (ListNotReceipt).
   eg_list: { en: 'The whole list', fil: 'Buong listahan' },
   eg_receipt: { en: 'Not one receipt', fil: 'Hindi resibo' },
   eg_both: { en: 'Send the whole list of payments, not one receipt', fil: 'I-send ang buong listahan ng payments, hindi isang resibo' },
   a_how: { en: 'I don’t know how', fil: 'Hindi ko alam paano' },
   a_nudge: { en: 'Need help? I can show you how.', fil: 'Kailangan ng tulong? Ituturo ko kung paano.' },
   a_show: { en: 'Show me how', fil: 'Ipakita kung paano' },
   cant_link: { en: 'I can’t do this', fil: 'Hindi ko magawa' },
   w_q: { en: 'Which one do you use?', fil: 'Alin ang gamit mo?' },
   w_other: { en: 'Other', fil: 'Iba' },
   w_more: { en: 'Which other one?', fil: 'Alin sa iba?' },
   w_nothere: { en: 'Not here', fil: 'Wala dito' },
   h_line: { en: 'Here is how to get it from **{app}**.', fil: 'Ganito ito kunin sa **{app}**.' },
   h_line_gen: { en: 'Here is the easy way.', fil: 'Ito ang madaling paraan.' },
   h_r_pdf: { en: 'Email PDF', fil: 'Email PDF' },
   h_r_file: { en: 'File', fil: 'File' },
   h_r_shot: { en: 'Screenshots', fil: 'Mga screenshot' },
   h_unver: { en: 'Reviewer: not checked on a phone yet', fil: 'Reviewer: hindi pa na-check sa phone' },
   h_own: { en: 'See it done', fil: 'Panoorin' },
   h_pw: { en: 'My file needs a password', fil: 'May password ang file ko' },
   h_add: { en: 'Add your pages', fil: 'Ilagay ang mga page' },
   // NEW 2026-12-21 (file first; Taglish needs the native check): the file steps' gold, the way out to screenshots,
   // and what screenshots must show (the whole month; no column cropped off).
   h_opening: { en: 'Opening your photos…', fil: 'Binubuksan ang photos mo…' }, // FIL: native check
   h_add_file: { en: 'Add the file', fil: 'Ilagay ang file' },
   h_nofile: { en: 'My app can’t make a file', fil: 'Walang file sa app ko' },
   sh_need1: { en: 'All of the last 30 days', fil: 'Buong huling 30 araw' },
   sh_need2: { en: 'Amount and balance showing, nothing cut off', fil: 'Kita ang halaga at balance, walang putol' },
   // NEW 2026-12-22 (George): originals only. The words live in originalsOnly.ts.
   orig: ORIGINALS_NOTE,
   h_again: { en: 'Show me how again', fil: 'Ipakita ulit kung paano' },
   g_1: { en: 'Open your app', fil: 'Buksan ang app mo' },
   g_2: { en: 'Tap History or Transactions', fil: 'I-tap ang History o Transactions' },
   g_3: { en: 'Screenshot every page for the last 30 days', fil: 'I-screenshot ang bawat page ng huling 30 araw' },
   gc_1: { en: 'Open GCash. Tap Transactions or Activity, not Inbox', fil: 'Buksan ang GCash. I-tap ang Transactions o Activity, hindi ang Inbox' },
   gc_2: { en: 'Scroll down. Tap “Request transaction history”', fil: 'Mag-scroll pababa. I-tap ang “Request transaction history”' },
   gc_3: { en: 'Check your email address. Pick the dates: 30 days', fil: 'I-check ang email address mo. Piliin ang petsa: 30 araw' },
   gc_4: { en: 'Tap Submit Request', fil: 'I-tap ang Submit Request' },
   gc_5: {
      en: 'Open the email “Your GCash Transaction History”. Use the PDF',
      fil: 'Buksan ang email na “Your GCash Transaction History”. Gamitin ang PDF'
   },
   bp_1: { en: 'Open the BPI app and log in', fil: 'Buksan ang BPI app at mag-log in' },
   bp_2: { en: 'Tap your account to see recent transactions', fil: 'I-tap ang account mo para makita ang recent transactions' },
   bp_3: { en: 'For a file, tap “My Statements”', fil: 'Para sa file, i-tap ang “My Statements”' },
   bp_4: { en: 'Pick the last 30 days. Tap Download', fil: 'Piliin ang huling 30 araw. I-tap ang Download' },
   my_1: { en: 'Open Maya. Find your Transactions', fil: 'Buksan ang Maya. Hanapin ang Transactions' },
   my_2: { en: 'Tap the download or mail icon', fil: 'I-tap ang download o mail icon' },
   my_3: { en: 'Open the email. Use the PDF', fil: 'Buksan ang email. Gamitin ang PDF' },
   bd_1: { en: 'Open BDO Online. Tap Accounts', fil: 'Buksan ang BDO Online. I-tap ang Accounts' },
   bd_2: { en: 'Tap your savings account', fil: 'I-tap ang savings account mo' },
   bd_3: { en: 'Tap More, then Statements or View eSOA', fil: 'I-tap ang More, tapos Statements o View eSOA' },
   ub_1: { en: 'Open UnionBank Online. Tap Accounts', fil: 'Buksan ang UnionBank Online. I-tap ang Accounts' },
   ub_2: { en: 'Tap your account', fil: 'I-tap ang account mo' },
   ub_3: { en: 'Tap Statements or Request Statement', fil: 'I-tap ang Statements o Request Statement' },
   ub_4: { en: 'Save the PDF', fil: 'I-save ang PDF' },
   h_try: { en: 'If your app looks different, use Screenshots.', fil: 'Kung iba ang itsura ng app mo, gamitin ang Screenshots.' },
   gs_1: { en: 'Open GCash. Tap Transactions or Activity, not Inbox', fil: 'Buksan ang GCash. I-tap ang Transactions o Activity, hindi ang Inbox' },
   gs_2: { en: 'Screenshot every page for the last 30 days', fil: 'I-screenshot ang bawat page ng huling 30 araw' },
   gt_1: { en: 'Open GoTyme. Tap Profile', fil: 'Buksan ang GoTyme. I-tap ang Profile' },
   gt_2: { en: 'Tap Bank statement', fil: 'I-tap ang Bank statement' },
   gt_3: { en: 'Check your email address. Fill in the details', fil: 'I-check ang email address mo. I-fill up ang details' },
   gt_4: { en: 'Open the email within an hour', fil: 'Buksan ang email sa loob ng isang oras' },
   gt_5: { en: 'Use the password in the email', fil: 'Gamitin ang password na nasa email' },
   ci_1: { en: 'Open CIMB Bank PH. Tap Accounts', fil: 'Buksan ang CIMB Bank PH. I-tap ang Accounts' },
   ci_2: { en: 'Tap View Details on your account', fil: 'I-tap ang View Details sa account mo' },
   ci_3: { en: 'Tap Statement, then Request for an eStatement', fil: 'I-tap ang Statement, tapos Request for an eStatement' },
   ci_4: { en: 'Pick the month. Tap Generate', fil: 'Piliin ang buwan. I-tap ang Generate' },
   ci_5: { en: 'Tap the download icon', fil: 'I-tap ang download icon' },
   sp_1: { en: 'Open Shopee. Tap ShopeePay', fil: 'Buksan ang Shopee. I-tap ang ShopeePay' },
   sp_2: { en: 'Tap the History tab', fil: 'I-tap ang History tab' },
   sp_3: { en: 'Tap the download icon', fil: 'I-tap ang download icon' },
   sp_4: { en: 'Pick the month', fil: 'Piliin ang buwan' },
   sp_5: { en: 'Tap “Open in other apps” to save the PDF', fil: 'I-tap ang “Open in other apps” para i-save ang PDF' },
   tk_1: { en: 'Open Tonik. Open your Savings or Stash', fil: 'Buksan ang Tonik. Buksan ang Savings o Stash mo' },
   tk_2: { en: 'See your transactions for the last 3 months', fil: 'Tingnan ang transactions ng huling 3 buwan' },
   tk_3: { en: 'Screenshot the last 30 days', fil: 'I-screenshot ang huling 30 araw' },
   co_1: { en: 'Open the Coins website, not the app', fil: 'Buksan ang Coins website, hindi ang app' },
   co_2: { en: 'Click Assets. Click Spot', fil: 'I-click ang Assets. I-click ang Spot' },
   co_3: { en: 'Click Download History, top right', fil: 'I-click ang Download History, sa taas-kanan' },
   co_4: { en: 'Pick PHP and the dates', fil: 'Piliin ang PHP at ang mga petsa' },
   pw_line: { en: 'That is fine. Add it as it is. I can usually open it.', fil: 'Okay lang ’yan. Ilagay mo lang nang ganyan. Kadalasan, nabubuksan ko naman.' },
   pw_cap: { en: 'If I can’t, I’ll ask you for the file’s password.', fil: 'Kung hindi, hihingin ko sa’yo ang password ng file.' },
   pw_hint_lab: { en: 'For {app}', fil: 'Para sa {app}' },
   pw_hint_gen: {
      en: 'The password is in the email or text that came with the file.',
      fil: 'Nasa email o text na kasama ng file ang password.'
   },
   u_q: { en: 'Add your pages. I’ll check the dates as you go.', fil: 'Ilagay ang mga page mo. Titingnan ko ang mga petsa habang naglalagay ka.' },
   // While their files are sent and read (the clock, "no need to send again" and the game are in ReadingWait).
   u_wait: { en: 'Thank you! You can wait here while I read.', fil: 'Salamat! Puwede kang maghintay dito habang nagbabasa ako.' },
   u_checking: { en: 'Checking the dates…', fil: 'Tinitingnan ang mga petsa…' },
   u_see: { en: 'I can see **{a}** to **{b}**.', fil: 'Kita ko ang **{a}** hanggang **{b}**.' },
   u_see2: { en: 'I can see **{a}** to **{b}** and **{c}** to **{d}**.', fil: 'Kita ko ang **{a}**–**{b}** at **{c}**–**{d}**.' },
   u_need: { en: 'I still need **{a}** to **{b}**.', fil: 'Kailangan ko pa ang **{a}** hanggang **{b}**.' },
   u_need1: { en: 'I still need **{a}**.', fil: 'Kailangan ko pa ang **{a}**.' },
   u_need2: {
      en: 'I still need **{a}** to **{b}** and **{c}** to **{d}**.',
      fil: 'Kailangan ko pa ang **{a}**–**{b}** at **{c}**–**{d}**.'
   },
   u_quiet: {
      en: 'Nothing after **{a}**? Then tap **That is all I have**.',
      fil: 'Wala nang transaction pagkatapos ng **{a}**? I-tap ang **Ito lang ang meron ako**.'
   },
   u_old: {
      en: 'This one is from before. I still need **{a}** to **{b}**.',
      fil: 'Luma na ito. Kailangan ko pa ang **{a}** hanggang **{b}**.'
   },
   u_full: { en: 'I can see all **30** days. Thank you!', fil: 'Kita ko na ang buong **30** araw. Salamat!' },
   // NEW 2026-12-23 (George; Taglish needs the native check): last month's full statement is enough on its own.
   u_month: { en: 'I can see all of **{m}**. Thank you!', fil: 'Kita ko na ang buong **{m}**. Salamat!' },
   u_seen_month: { en: 'All of {m}', fil: 'Buong {m}' },
   u_none: { en: 'No pages yet', fil: 'Wala pang page' },
   u_n1: { en: '1 page', fil: '1 page' },
   u_n: { en: '{n} pages', fil: '{n} page' },
   u_seen_lab: { en: 'Seen: {a} to {b}', fil: 'Kita: {a} – {b}' },
   u_seen_lab2: { en: 'Seen: {a}–{b}, {c}–{d}', fil: 'Kita: {a}–{b}, {c}–{d}' },
   u_seen_all: { en: 'All 30 days', fil: 'Buong 30 araw' },
   u_from: { en: '30 days ago', fil: '30 araw ang nakaraan' },
   u_to: { en: 'Today', fil: 'Ngayon' },
   u_more: { en: 'Add more pages', fil: 'Magdagdag ng page' },
   u_all: { en: 'That is all I have', fil: 'Ito lang ang meron ako' },
   u_send1: { en: 'Send 1 page', fil: 'I-send ang 1 page' },
   u_send: { en: 'Send {n} pages', fil: 'I-send ang {n} page' },
   u_another: { en: '+ Add another page', fil: '+ Isa pang page' },
   k_read: { en: 'One moment', fil: 'Sandali lang' },
   doc_history: { en: 'pages', fil: 'mga page' },
   read_1: { en: 'Reading your {doc}…', fil: 'Binabasa ang {doc} mo…' },
   read_2: { en: 'Checking the dates…', fil: 'Tinitingnan ang mga petsa…' },
   read_3: { en: 'Adding it up…', fil: 'Kinukuwenta…' },
   read_done: { en: 'All read. Thank you for waiting!', fil: 'Nabasa ko na. Salamat sa paghihintay!' },
   read_s1: { en: 'Reading', fil: 'Binabasa' },
   read_s2: { en: 'Dates', fil: 'Mga petsa' },
   read_s3: { en: 'Adding it up', fil: 'Kinukuwenta' },
   read_cap: { en: 'Less than a minute. Keep this open.', fil: 'Wala pang isang minuto. Huwag isara.' },
   saw: { en: 'I see about **₱{in}** came in this month.', fil: 'Mga **₱{in}** ang pumasok ngayong buwan.' },
   saw_fb: { en: 'Thank you for showing me.', fil: 'Salamat sa pagpapakita.' },
   bt_q: {
      en: 'I see about **₱{bet}** going out to apps and sites this month. Is that right?',
      fil: 'Mga **₱{bet}** ang lumabas papunta sa mga app at site ngayong buwan. Tama ba?' // FIL: native check
   },
   bt_a: { en: 'Yes, about that', fil: 'Oo, mga ganyan' },
   bt_b: { en: 'No, it’s less', fil: 'Hindi, mas maliit' },
   bt_c: { en: 'No, it’s more', fil: 'Hindi, mas malaki' },
   bt_fb: { en: 'Thank you for telling me.', fil: 'Salamat sa pagsasabi.' },
   us_q: { en: 'One last question: who uses this account?', fil: 'Huling tanong: sino ang gumagamit ng account na ito?' },
   us_me: { en: 'Only me', fil: 'Ako lang' },
   us_both: { en: 'Me and someone else', fil: 'Ako at may iba pa' },
   us_other: { en: 'It is not my account', fil: 'Hindi ko account ito' },
   k_loan: { en: 'Before your new loan', fil: 'Bago ang bagong loan mo' },
   l_q: { en: 'Before your new loan, show me your last **30** days.', fil: 'Bago ang bagong loan mo, ipakita ang huling **30** araw.' },
   l_stale: { en: 'Your last one is from **{date}**.', fil: 'Ang huli mo ay noong **{date}** pa.' },
   // Names the paper (George, 2026-12-26): "I don't have one from you yet" alone on the screen said nothing.
   l_first: { en: 'You haven’t sent me your GCash or bank history yet.', fil: 'Hindi mo pa nase-send sa akin ang GCash o bank history mo.' }, // FIL: native check
   l_first_app: { en: 'You haven’t sent me your **{app}** history yet.', fil: 'Hindi mo pa nase-send sa akin ang **{app}** history mo.' }, // FIL: native check
   l_same: { en: '{app}, like last time', fil: '{app}, gaya ng dati' },
   l_change: { en: 'Change', fil: 'Palitan' },
   l_fresh: { en: 'I need a new one each time. It only takes a minute.', fil: 'Kailangan ko ng bago kada request. Isang minuto lang.' },
   l_done_btn: { en: 'Continue to your request', fil: 'Ituloy ang request mo' },
   f_title: { en: 'Your request', fil: 'Request mo' },
   f_amt: { en: 'How much?', fil: 'Magkano?' },
   f_cap: { en: 'The request form continues here.', fil: 'Dito tuloy ang request form.' },
   k_oops: { en: 'One small thing', fil: 'Isang maliit na bagay lang' },
   p_wrong: {
      en: 'This looks like a **payslip**. I need the list of money in and out.',
      fil: 'Mukhang **payslip** ito. Listahan ng pumasok at lumabas na pera ang kailangan ko.'
   },
   p_wrong_link: { en: 'I know how. Add the right one', fil: 'Alam ko na. Ilagay ang tama' },
   p_blur: { en: 'I can’t read this one. Can you send a clearer one?', fil: 'Hindi ko ito mabasa. Puwede ka bang mag-send ng mas malinaw?' },
   p_blur_n1: { en: 'A screenshot, not a photo of a screen', fil: 'Screenshot, hindi photo ng screen' },
   p_blur_n2: { en: 'The whole page, with the dates', fil: 'Buong page, kita ang mga petsa' },
   p_blur_btn: { en: 'Add it again', fil: 'Ilagay ulit' },
   // FIL: native check (the cut-off card, 2026-12-21)
   p_cut: { en: 'The amounts are cut off on this one.', fil: 'Putol ang mga halaga dito.' },
   p_cut_n1: { en: 'The whole page, nothing cut off', fil: 'Buong page, walang putol' },
   p_cut_n2: { en: 'Amount and balance on every line', fil: 'Kita ang halaga at balance sa bawat linya' },
   p_cut_n0: { en: 'The PDF file itself, not a screenshot of it', fil: 'Ang PDF file mismo, hindi screenshot nito' },
   p_cut_pdf: { en: 'Show me how to get the {app} PDF', fil: 'Ipakita kung paano kunin ang PDF ng {app}' },
   p_cut_shot: { en: 'Send the whole page instead', fil: 'I-send na lang ang buong page' },
   p_name: {
      en: 'This one has another name on it. I need the one in your name.',
      fil: 'Ibang pangalan ang nakalagay dito. ’Yung nakapangalan sa’yo ang kailangan ko.'
   },
   p_name_btn: { en: 'Add mine', fil: 'Ilagay ang akin' },
   p_name_link: { en: 'It is mine. The name is different.', fil: 'Akin ito. Iba lang ang pangalan.' },
   u_unlock: { en: 'This file is locked. Let me open it…', fil: 'Naka-lock ang file. Bubuksan ko…' },
   p_lock: { en: 'This file is locked. What is its password?', fil: 'Naka-lock ang file na ito. Ano ang password nito?' },
   // GCash locks its file with the surname + the last 4 digits of that GCash's number: the number is all we miss
   // (George, 2026-12-26: asking for a "password" feels wrong). Never stored (statementPasswords.ts typedTries).
   // FIL: native check
   p_lock_num: {
      en: 'This file is locked. Which number is your GCash under?',
      fil: 'Naka-lock ang file na ito. Anong number ang gamit ng GCash mo?'
   },
   p_lock_num_ph: { en: 'Your GCash number', fil: 'GCash number mo' },
   p_lock_why: {
      en: 'GCash locks this file with your name and number. That is why I ask.',
      fil: 'Nila-lock ng GCash ang file gamit ang pangalan at number mo. Kaya ako nagtatanong.'
   },
   p_lock_shots: { en: 'Send screenshots instead', fil: 'Screenshots na lang ang i-send' },
   p_lock_pw: { en: 'I know the file’s password', fil: 'Alam ko ang password ng file' },
   p_lock_again: { en: 'That did not open it. Try once more?', fil: 'Hindi nabuksan. Subukan ulit?' },
   p_lock_ph: { en: 'File password', fil: 'Password ng file' },
   p_lock_btn: { en: 'Open it', fil: 'Buksan' },
   p_lock_cap: {
      en: 'I only use it to open this file. Never your MPIN or login.',
      fil: 'Pambukas ko lang ito ng file. Hinding-hindi ko hihingin ang MPIN o login mo.'
   },
   p_lock3: { en: 'No problem. Let’s do it another way.', fil: 'Walang problema. Ibang paraan na lang.' },
   l3_1: { en: 'Save a copy without a password', fil: 'Mag-save ng kopyang walang password' },
   l3_1s: { en: 'Open the PDF › Share or Print › Save as PDF', fil: 'Buksan ang PDF › Share o Print › Save as PDF' },
   l3_2: { en: 'Screenshot every page', fil: 'I-screenshot ang bawat page' },
   l3_3: { en: 'Photo with another phone', fil: 'Photo gamit ang ibang phone' },
   p_block: {
      en: 'Oh no, your pictures did not open here. Not your fault!',
      fil: 'Naku, hindi nabuksan ang mga photo mo dito. Hindi mo kasalanan!'
   },
   p_block_again: { en: 'Try again', fil: 'Subukan ulit' },
   // NEW (fix round 2026-11-30, could-not-check): not in the design's STRINGS.md; Taglish needs the native check.
   p_nocheck: { en: 'I couldn’t check it just now. Not your fault.', fil: 'Hindi ko ito ma-check ngayon. Hindi mo kasalanan.' },
   p_nocheck2: {
      en: 'I can’t check it right now. Not your fault. A teammate will look at it.',
      fil: 'Hindi ko ma-check ngayon. Hindi mo kasalanan. Titingnan ito ng teammate.'
   },
   // Not here: their own send page (moodeng.app/send/…) in Chrome / Safari, no sign-in. FIL: native check
   b_open: { en: 'Open in {b}', fil: 'Buksan sa {b}' },
   b_here: { en: 'Open my send page', fil: 'Buksan ang send page ko' },
   b_copy: { en: 'Copy my link', fil: 'Kopyahin ang link ko' },
   b_copied: { en: 'Link copied ✓', fil: 'Nakopya ang link ✓' },
   b_line: { en: 'Let’s add it in **{b}**. No sign-in needed.', fil: 'Ilagay natin sa **{b}**. Hindi na kailangang mag-sign in.' },
   b_line_here: {
      en: 'You have your own **send page**. Use it here or on another phone. No sign-in needed.',
      fil: 'May sarili kang **send page**. Gamitin dito o sa ibang phone. Hindi na kailangang mag-sign in.'
   },
   b_n1: { en: 'Any proof works: GCash history, payslip, bank', fil: 'Kahit anong proof: GCash history, payslip, bank' },
   b_n2: { en: 'Then come back here. It goes on by itself.', fil: 'Tapos bumalik dito. Kusa itong tutuloy.' },
   b_wait: { en: 'I’m waiting for your file. Then we go on.', fil: 'Hinihintay ko ang file mo. Tapos tutuloy tayo.' },
   b_sent: { en: 'I sent it', fil: 'Na-send ko na' },
   rd_line: { en: 'I have your files! I’m still reading them.', fil: 'Nasa akin na ang mga file mo! Binabasa ko pa.' },
   rd_note: { en: 'A few minutes. No need to send them again.', fil: 'Ilang minuto lang. Hindi na kailangang i-send ulit.' },
   ct_line: { en: 'That’s okay. What is the problem?', fil: 'Okay lang ’yan. Ano ang problema?' },
   ct_1: { en: 'My phone won’t let me screenshot', fil: 'Ayaw mag-screenshot ng phone ko' },
   ct_2: { en: 'I don’t have one', fil: 'Wala ako nito' },
   h_noshot: { en: 'My phone won’t let me screenshot', fil: 'Ayaw mag-screenshot ng phone ko' },
   p_blank: {
      en: 'That came out blank. Your app may block screenshots.',
      fil: 'Blangko ang lumabas. Baka bawal mag-screenshot sa app mo.'
   },
   p_blank_btn: { en: 'See other ways', fil: 'Tingnan ang ibang paraan' },
   ns_line: {
      en: 'Your app keeps its screen private. Not your fault!',
      fil: 'Naka-private ang screen ng app mo. Hindi mo kasalanan!'
   },
   ns_q: { en: 'Here are other ways. Pick one.', fil: 'Ito ang ibang paraan. Pumili ng isa.' },
   ns_file: { en: 'Get the {app} file instead', fil: 'Kunin na lang ang file ng {app}' },
   ns_file_s: { en: 'No screenshot needed', fil: 'Hindi kailangan ng screenshot' },
   ns_photo: { en: 'Photo with another phone', fil: 'Photo gamit ang ibang phone' },
   ns_photo_s: { en: 'Ask someone at home', fil: 'Magpatulong sa kasama sa bahay' },
   ns_web: { en: 'Use the website on a computer', fil: 'Gamitin ang website sa computer' },
   ns_other: { en: 'Show other proof', fil: 'Magpakita ng ibang proof' },
   ns_none: { en: 'I can’t do any of these', fil: 'Hindi ko magawa ang kahit alin dito' },
   ph_line: { en: 'Ask someone to take photos of your screen.', fil: 'Magpakuha ng photo ng screen mo sa iba.' },
   ph_1: { en: 'Hold steady. One page per photo', fil: 'I-steady ang phone. Isang page kada photo' },
   ph_2: { en: 'Dates and amounts easy to read', fil: 'Malinaw ang mga petsa at halaga' },
   ph_3: { en: 'No glare on the screen', fil: 'Walang glare sa screen' },
   wb_line: { en: 'On a computer, your bank’s website can give the file.', fil: 'Sa computer, makukuha ang file sa website ng bangko mo.' },
   wb_1: { en: 'Log in on the bank’s own website', fil: 'Mag-log in sa mismong website ng bangko' },
   wb_2: { en: 'Download the statement for the last 30 days', fil: 'I-download ang statement ng huling 30 araw' },
   wb_3: { en: 'Add the file here', fil: 'Ilagay dito ang file' },
   wb_btn: { en: 'Add the file', fil: 'Ilagay ang file' },
   alt_line: { en: 'No problem. Pick another way.', fil: 'Walang problema. Pumili ng ibang paraan.' },
   alt_1: { en: 'Passbook photo', fil: 'Photo ng passbook' },
   alt_1s: { en: 'The pages with your last 30 days', fil: 'Mga page ng huling 30 araw mo' },
   alt_2: { en: 'Remittance receipts', fil: 'Mga resibo ng padala' },
   alt_2s: { en: 'Every receipt from the last 30 days', fil: 'Lahat ng resibo sa huling 30 araw' },
   alt_3: { en: 'Employer chat + deposits', fil: 'Chat sa employer + deposits' },
   alt_3s: { en: 'Your pay messages and the money arriving', fil: 'Mga mensahe ng sweldo at ang perang dumating' },
   alt_4: { en: 'ATM receipts or mini-statement', fil: 'Mga resibo sa ATM o mini-statement' },
   alt_4s: { en: 'From the last 30 days', fil: 'Mula sa huling 30 araw' },
   alt_none: { en: 'None of these', fil: 'Wala sa mga ito' },
   ad_line: { en: 'Okay! Put it on my desk.', fil: 'Sige! Ilagay sa mesa ko.' },
   ad_n1: { en: 'A photo or a screenshot', fil: 'Photo o screenshot' },
   ad_n2: { en: 'Every page you have', fil: 'Lahat ng page na meron ka' },
   ad_btn: { en: 'Add photos', fil: 'Ilagay ang mga photo' },
   ad_got: { en: 'Got it. Thank you!', fil: 'Nakuha ko. Salamat!' },
   // NEW 2026-12-15: little money in this account → ask once for the one they use most (machine.askSecondAccount).
   k_quiet: { en: 'One more thing', fil: 'May isa pa' },
   q_thanks: { en: 'Thank you! This still helps us, even if you don’t use it much.', fil: 'Salamat! Nakakatulong pa rin ito, kahit bihira mong gamitin.' },
   q_thanks_app: {
      en: 'Thank you! Your **{app}** still helps us, even if you don’t use it much.',
      fil: 'Salamat! Nakakatulong pa rin ang **{app}** mo, kahit bihira mong gamitin.'
   },
   q_ask: {
      en: 'I don’t see much money moving here. Show me the one you use most too.',
      fil: 'Kaunti lang ang galaw ng pera dito. Ipakita rin ang pinakamadalas mong gamitin.'
   },
   q_n1: { en: 'Maya, your bank, or another pay app', fil: 'Maya, bangko mo, o ibang pay app' },
   q_n2: { en: 'Where your pay or sales come in', fil: 'Kung saan pumapasok ang sweldo o benta mo' },
   q_add: { en: 'Add another account', fil: 'Magdagdag ng isa pang account' },
   q_only: { en: 'This is the only one I use', fil: 'Ito lang ang gamit ko' },
   q_which: { en: 'Which one do you use most?', fil: 'Alin ang pinakamadalas mong gamitin?' },
   // NEW 2026-12-27 (Taglish needs the native check): the same card for an account in another currency (Wise, PayPal). It can
   // be full of money, so never "I don't see much money": we ask for the account they spend from.
   q_fx: { en: 'Thank you! This helps us.', fil: 'Salamat! Nakakatulong ito.' },
   q_fx_ask: { en: 'Which account do you spend from? Show me that one too.', fil: 'Aling account ang ginagamit mo sa gastos? Ipakita rin iyon.' },
   q_fx_n1: { en: 'GCash, Maya or your bank', fil: 'GCash, Maya o bangko mo' },
   q_fx_n2: { en: 'Where you pay for food and bills', fil: 'Pambayad mo sa pagkain at bills' },
   q_fx_which: { en: 'Which one do you spend from?', fil: 'Alin ang ginagamit mo sa gastos?' },
   d_all: { en: 'All set. Thank you!', fil: 'Ayos na. Salamat!' },
   d_part: { en: 'Thank you. A teammate may ask for the rest.', fil: 'Salamat. Baka hingin ng teammate ang kulang.' },
   d_person: { en: 'Thank you. A teammate will look at it.', fil: 'Salamat. Titingnan ito ng teammate.' },
   d_note: { en: 'We’ll message you on Messenger.', fil: 'Ime-message ka namin sa Messenger.' },
   // ── NEW 2026-12-01: proof required at registration (switch proof_required). The cards change in place:
   // pose, her words (firmer each time), the chances meter. Taglish NEEDS NATIVE CHECK (not in STRINGS.md).
   mt_label: { en: 'Your approval chances', fil: 'Tsansa mong ma-approve' },
   mt_low: { en: 'Low', fil: 'Mababa' },
   mt_ok: { en: 'Okay', fil: 'Okay' },
   mt_good: { en: 'Good', fil: 'Maganda' },
   mt_down_skip: { en: 'No proof added: your chances went down.', fil: 'Walang proof: bumaba ang tsansa mo.' },
   mt_down_wrong: { en: 'Not the right page: your chances went down.', fil: 'Hindi ito ang tamang page: bumaba ang tsansa mo.' },
   mt_up: { en: 'I can read it: your chances went up!', fil: 'Nabasa ko: tumaas ang tsansa mo!' },
   mt_up_voice: { en: 'I can hear you: your chances went up!', fil: 'Naririnig na kita: tumaas ang tsansa mo!' },
   mt_down_silent: { en: 'No voice heard: your chances went down.', fil: 'Walang boses na narinig: bumaba ang tsansa mo.' },
   x_wrong1: { en: 'Almost! Open **Transactions** in {app} and send that list.', fil: 'Malapit na! Buksan ang **Transactions** sa {app} at i-send ang listahang iyon.' },
   x_skip1: { en: 'Everyone with {app} has this. It’s in **Transactions**.', fil: 'Meron nito ang lahat ng may {app}. Nasa **Transactions** ito.' },
   x_2: { en: 'This is not good. Without proof, your chances drop a lot.', fil: 'Hindi ito maganda. Kapag walang proof, bababa nang malaki ang tsansa mo.' },
   x_3: {
      en: 'I can’t send your application without income proof (or your GCash history). Add it here, or send it another way.',
      fil: 'Hindi ko ma-send ang application mo nang walang income proof (o GCash history mo). Ilagay dito, o i-send sa ibang paraan.'
   },
   x_add: { en: 'Add proof', fil: 'Ilagay ang proof' },
   x_where: { en: 'Show me where in {app}', fil: 'Ituro kung saan sa {app}' },
   x_send: { en: 'Send it another way', fil: 'I-send sa ibang paraan' },
   x_payslip: { en: 'I’ll send a payslip instead', fil: 'Payslip na lang ang ise-send ko' },
   dk_home: { en: 'This is your {app} home screen. I need Transactions.', fil: 'Home screen ito ng {app} mo. Transactions ang kailangan ko.' },
   dk_receipt: { en: 'This is one receipt. I need the Transactions list.', fil: 'Isang resibo lang ito. Ang listahan sa Transactions ang kailangan ko.' },
   dk_qr: { en: 'This is a QR code. I need the Transactions list.', fil: 'QR code ito. Ang listahan sa Transactions ang kailangan ko.' },
   dk_id: { en: 'This is an ID. I need the Transactions list.', fil: 'ID ito. Ang listahan sa Transactions ang kailangan ko.' },
   dk_payslip: { en: 'This is a payslip. I need the Transactions list.', fil: 'Payslip ito. Ang listahan sa Transactions ang kailangan ko.' },
   dk_bill: { en: 'This is a bill. I need the Transactions list.', fil: 'Bill ito. Ang listahan sa Transactions ang kailangan ko.' },
   dk_other: { en: 'This isn’t your transaction list.', fil: 'Hindi ito ang listahan ng transactions mo.' },
   ck_wait: { en: 'Checking…', fil: 'Chine-check…' },
   ck_none: { en: 'I don’t see it yet. It can take a minute.', fil: 'Hindi ko pa ito nakikita. Baka abutin ng isang minuto.' },
   ck_bad: {
      en: 'I got it, but I can’t use it as proof. Send your Transactions list or a payslip.',
      fil: 'Natanggap ko, pero hindi ito puwedeng proof. I-send ang listahan sa Transactions o payslip.'
   },
   ck_got: { en: 'Got it! Thank you.', fil: 'Natanggap ko! Salamat.' },
   ck_again: { en: 'Check again', fil: 'Tingnan ulit' },
   ck_later: { en: 'I’ll come back later', fil: 'Babalik ako mamaya' },
   lt_line: {
      en: 'Okay! Your answers are saved. Send it when you can, then come back. I’ll remind you.',
      fil: 'Sige! Naka-save ang mga sagot mo. I-send kapag kaya mo na, tapos bumalik. Ipapaalala ko sa’yo.'
   },
   lt_note: { en: 'Your application is sent once your proof is in.', fil: 'Mase-send ang application mo kapag nandito na ang proof mo.' }
} as const satisfies Record<string, Record<ILang, string>>;

export type StatementKey = keyof typeof STATEMENT_STRINGS;

/**
 * Bahasa, Thai, Vietnamese for the lines built around a name, a date or a count ({x}), and for the meter's words (its bar is
 * named "label: word" in one piece). The page translation looks up whole texts, so it can never find these: S() in
 * words.ts takes them from here when the page is in one of these languages. Everything else on these cards is
 * translated by the page (src/i18n). No ** here: in these languages a said line is one plain sentence.
 * p_wrong is not here: the step swaps its word in the English, and each result has its own page translation.
 */
export type PageLang = 'id' | 'th' | 'vi';
export const STATEMENT_WHOLE: Partial<Record<StatementKey, Record<PageLang, string>>> = {
   h_line: { id: 'Begini cara mendapatkannya dari {app}.', th: 'วิธีรับไฟล์หรือรายการจาก {app} เป็นแบบนี้', vi: 'Đây là cách lấy từ {app}.' },
   u_see: { id: 'Aku bisa lihat {a} sampai {b}.', th: 'ฉันเห็น {a} ถึง {b} แล้ว', vi: 'Mình thấy {a} đến {b}.' },
   u_see2: { id: 'Aku bisa lihat {a}–{b} dan {c}–{d}.', th: 'ฉันเห็น {a}–{b} และ {c}–{d} แล้ว', vi: 'Mình thấy {a}–{b} và {c}–{d}.' },
   u_need: { id: 'Aku masih butuh {a} sampai {b}.', th: 'ฉันยังขาด {a} ถึง {b}', vi: 'Mình vẫn cần {a} đến {b}.' },
   u_need1: { id: 'Aku masih butuh {a}.', th: 'ฉันยังขาด {a}', vi: 'Mình vẫn cần {a}.' },
   u_need2: { id: 'Aku masih butuh {a}–{b} dan {c}–{d}.', th: 'ฉันยังขาด {a}–{b} และ {c}–{d}', vi: 'Mình vẫn cần {a}–{b} và {c}–{d}.' },
   // Names the button u_all: the same words as its page translation.
   u_quiet: {
      id: 'Tidak ada lagi setelah {a}? Ketuk “Hanya ini yang aku punya”.',
      th: 'หลังจาก {a} ไม่มีแล้วใช่ไหม? แตะ “ฉันมีแค่นี้”',
      vi: 'Sau {a} không còn gì? Nhấn “Tôi chỉ có vậy”.'
   },
   u_old: {
      id: 'Yang ini sudah lama. Aku masih butuh {a} sampai {b}.',
      th: 'อันนี้เก่าแล้ว ฉันยังขาด {a} ถึง {b}',
      vi: 'Cái này cũ rồi. Mình vẫn cần {a} đến {b}.'
   },
   u_month: { id: 'Aku bisa lihat seluruh {m}. Terima kasih!', th: 'ฉันเห็นครบทั้งเดือน{m}แล้ว ขอบคุณ!', vi: 'Mình thấy đủ cả {m}. Cảm ơn bạn!' },
   u_seen_month: { id: 'Seluruh {m}', th: 'ทั้งเดือน{m}', vi: 'Cả {m}' },
   u_seen_lab: { id: 'Terlihat: {a} – {b}', th: 'เห็นแล้ว: {a} – {b}', vi: 'Đã thấy: {a} – {b}' },
   u_seen_lab2: { id: 'Terlihat: {a}–{b}, {c}–{d}', th: 'เห็นแล้ว: {a}–{b}, {c}–{d}', vi: 'Đã thấy: {a}–{b}, {c}–{d}' },
   u_n: { id: '{n} halaman', th: '{n} หน้า', vi: '{n} trang' },
   u_send: { id: 'Kirim {n} halaman', th: 'ส่ง {n} หน้า', vi: 'Gửi {n} trang' },
   saw: { id: 'Aku lihat sekitar ₱{in} masuk bulan ini.', th: 'ฉันเห็นว่าเดือนนี้มีเงินเข้าประมาณ ₱{in}', vi: 'Mình thấy khoảng ₱{in} tiền vào trong tháng này.' },
   bt_q: {
      id: 'Aku lihat sekitar ₱{bet} keluar ke aplikasi dan situs bulan ini. Benar?',
      th: 'ฉันเห็นว่าเดือนนี้มีเงินออกไปยังแอปและเว็บต่าง ๆ ประมาณ ₱{bet} ใช่ไหม?',
      vi: 'Mình thấy khoảng ₱{bet} chuyển đến các ứng dụng và trang web tháng này. Đúng không?'
   },
   us_q: {
      id: 'Satu pertanyaan terakhir: siapa yang memakai rekening ini?',
      th: 'คำถามสุดท้าย: ใครใช้บัญชีนี้บ้าง?',
      vi: 'Câu hỏi cuối: ai dùng tài khoản này?'
   },
   us_me: { id: 'Hanya aku', th: 'ฉันคนเดียว', vi: 'Chỉ mình tôi' },
   us_both: { id: 'Aku dan orang lain', th: 'ฉันกับคนอื่น', vi: 'Tôi và người khác' },
   us_other: { id: 'Ini bukan rekeningku', th: 'ไม่ใช่บัญชีของฉัน', vi: 'Đây không phải tài khoản của tôi' },
   l_stale: { id: 'Yang terakhir darimu tanggal {date}.', th: 'อันล่าสุดของคุณเป็นของวันที่ {date}', vi: 'Bản gần nhất của bạn là ngày {date}.' },
   l_first_app: {
      id: 'Kamu belum mengirim riwayat {app} kamu.',
      th: 'คุณยังไม่ได้ส่งประวัติ {app} ให้ฉัน',
      vi: 'Bạn chưa gửi cho mình lịch sử {app}.'
   },
   l_same: { id: '{app}, seperti sebelumnya', th: '{app} เหมือนครั้งก่อน', vi: '{app}, như lần trước' },
   p_cut_pdf: { id: 'Tunjukkan cara mendapatkan PDF {app}', th: 'แสดงวิธีรับ PDF ของ {app}', vi: 'Chỉ cho tôi cách lấy PDF của {app}' },
   ns_file: { id: 'Ambil file dari {app} saja', th: 'ใช้ไฟล์จาก {app} แทน', vi: 'Hoặc lấy tệp từ {app}' },
   q_thanks_app: {
      id: 'Terima kasih! {app} kamu tetap membantu kami, meski jarang dipakai.',
      th: 'ขอบคุณ! {app} ของคุณยังช่วยเราได้ แม้คุณจะไม่ค่อยได้ใช้',
      vi: 'Cảm ơn bạn! {app} của bạn vẫn giúp được chúng tôi, dù bạn ít dùng.'
   },
   mt_label: { id: 'Peluangmu disetujui', th: 'โอกาสที่คุณจะได้รับอนุมัติ', vi: 'Cơ hội được duyệt của bạn' },
   mt_low: { id: 'Rendah', th: 'ต่ำ', vi: 'Thấp' },
   mt_ok: { id: 'Cukup', th: 'พอใช้', vi: 'Tạm ổn' },
   mt_good: { id: 'Bagus', th: 'ดี', vi: 'Tốt' },
   x_wrong1: {
      id: 'Hampir! Buka Transactions di {app} dan kirim daftar itu.',
      th: 'เกือบแล้ว! เปิด Transactions ใน {app} แล้วส่งรายการนั้นมา',
      vi: 'Gần được rồi! Mở Transactions trong {app} rồi gửi danh sách đó.'
   },
   x_skip1: {
      id: 'Semua pengguna {app} punya ini. Adanya di Transactions.',
      th: 'ทุกคนที่ใช้ {app} มีสิ่งนี้ อยู่ใน Transactions',
      vi: 'Ai dùng {app} cũng có cái này. Nó nằm trong Transactions.'
   },
   x_where: { id: 'Tunjukkan letaknya di {app}', th: 'แสดงให้ดูว่าอยู่ตรงไหนใน {app}', vi: 'Chỉ cho tôi chỗ đó trong {app}' },
   dk_home: {
      id: 'Ini layar utama {app} kamu. Aku butuh Transactions.',
      th: 'นี่คือหน้าแรกของ {app} ฉันต้องการ Transactions',
      vi: 'Đây là màn hình chính {app} của bạn. Mình cần Transactions.'
   }
};
