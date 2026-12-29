// Thai for the wallet and form error texts, added 2026-12-25. Each key is the exact English text the page shows.
export const thErrors: Record<string, string> = {
   'We are getting the newest version of Moodeng. This page opens by itself.':
      'กำลังโหลด Moodeng เวอร์ชันล่าสุด หน้านี้จะเปิดเอง',
   "Your wallet was made, but we couldn't save it to your account. Tap the button again — you'll get the same wallet.":
      'สร้างกระเป๋าเงินของคุณแล้ว แต่เราบันทึกลงในบัญชีของคุณไม่สำเร็จ แตะปุ่มอีกครั้ง — คุณจะได้กระเป๋าเงินเดิม',
   "Couldn't finish setting up your wallet": 'ยังตั้งค่ากระเป๋าเงินของคุณไม่เสร็จ',
   'Wallet service is not configured.': 'ยังไม่ได้ตั้งค่าบริการกระเป๋าเงิน',
   'Wallet service error (500)': 'บริการกระเป๋าเงินเกิดข้อผิดพลาด (500)',
   'Could not reach the server for the wallet code.': 'เชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดกระเป๋าเงินไม่ได้',
   'Instant Wallet signer is unavailable in this browser session.': 'ใช้ Instant Wallet ในเซสชันเบราว์เซอร์นี้ไม่ได้',
   'A quick face scan is needed before we can create your Instant Wallet.':
      'ต้องสแกนใบหน้าสั้น ๆ ก่อน เราจึงจะสร้าง Instant Wallet ให้คุณได้',
   'Your face scan is still being checked. This usually takes a few seconds.':
      'กำลังตรวจสอบการสแกนใบหน้าของคุณอยู่ ปกติจะใช้เวลาเพียงไม่กี่วินาที',
   'This face is already linked to another Moodeng account. Each person can have one Instant Wallet.':
      'ใบหน้านี้เชื่อมกับบัญชี Moodeng อื่นอยู่แล้ว แต่ละคนมี Instant Wallet ได้เพียงหนึ่งกระเป๋า',
   "This doesn't match the face used to verify this account. Please scan again as the account holder.":
      'ใบหน้านี้ไม่ตรงกับใบหน้าที่ใช้ยืนยันตัวตนของบัญชีนี้ โปรดให้เจ้าของบัญชีสแกนอีกครั้ง',
   "We couldn't complete your face scan. Please try again in good lighting.":
      'เราสแกนใบหน้าของคุณไม่สำเร็จ โปรดลองอีกครั้งในที่ที่มีแสงสว่างเพียงพอ',
   'A quick face check is needed before you can move your loan out of your wallet.':
      'ต้องสแกนใบหน้าสั้น ๆ ก่อน คุณจึงจะย้ายเงินกู้ออกจากกระเป๋าเงินได้',
   'Username is required': 'ต้องกรอกชื่อผู้ใช้',
   'Username must be between 3 and 20 characters': 'ชื่อผู้ใช้ต้องมี 3 ถึง 20 ตัวอักษร',
   'Username can only contain letters, numbers, underscores, and hyphens': 'ชื่อผู้ใช้มีได้เฉพาะตัวอักษร ตัวเลข ขีดล่าง และขีดกลาง',
   'Invalid email format': 'รูปแบบอีเมลไม่ถูกต้อง',
   'Email is too long': 'อีเมลยาวเกินไป',
   'Password is required': 'ต้องกรอกรหัสผ่าน',
   'Invalid password': 'รหัสผ่านไม่ถูกต้อง',
   'Password is too long': 'รหัสผ่านยาวเกินไป',
   'Password can only contain letters, numbers, and special characters: !@#$%^&*()+=._-':
      'รหัสผ่านมีได้เฉพาะตัวอักษร ตัวเลข และอักขระพิเศษ: !@#$%^&*()+=._-',
   'Wallet address is required': 'ต้องกรอกที่อยู่กระเป๋าเงิน',
   'Invalid Ethereum wallet address format': 'รูปแบบที่อยู่กระเป๋าเงิน Ethereum ไม่ถูกต้อง',
   'Loan amount must be positive and not exceed 1 billion': 'จำนวนเงินกู้ต้องมากกว่าศูนย์และไม่เกิน 1 พันล้าน',
   'Repaid amount must be non-negative and not exceed 1 billion': 'จำนวนเงินที่ชำระคืนแล้วต้องไม่ติดลบและไม่เกิน 1 พันล้าน',
   'Loan period must be between 1 and 3650 days (10 years)': 'ระยะเวลาเงินกู้ต้องอยู่ระหว่าง 1 ถึง 3650 วัน (10 ปี)',
   'Reason is required': 'ต้องกรอกเหตุผล',
   'Reason cannot be empty': 'ช่องเหตุผลต้องไม่เว้นว่าง',
   'Reason exceeds maximum length of 500 characters': 'เหตุผลยาวเกิน 500 ตัวอักษร',
   'Telegram username is required': 'ต้องกรอกชื่อผู้ใช้ Telegram',
   'Telegram username must be between 5 and 32 characters': 'ชื่อผู้ใช้ Telegram ต้องมี 5 ถึง 32 ตัวอักษร',
   'Telegram username can only contain letters, numbers, and underscores': 'ชื่อผู้ใช้ Telegram มีได้เฉพาะตัวอักษร ตัวเลข และขีดล่าง',
   'The Instant Wallet is available to borrowers only.': 'Instant Wallet มีให้เฉพาะผู้ยืมเท่านั้น',
   'Confirm your email first.': 'ยืนยันอีเมลของคุณก่อน',
   'Failed to create verification session': 'เริ่มการยืนยันตัวตนไม่สำเร็จ',
   'Could not check cash-out eligibility.': 'ตรวจสอบไม่ได้ว่าถอนเงินครั้งนี้ได้หรือไม่'
};
