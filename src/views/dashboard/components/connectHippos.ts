// connectKit's per-moment hippo art, apart from it so a screen that needs only the picture doesn't load the kit (same character as the dashboard's Rookie hippos, one pose per moment).
export const CONNECT_HIPPOS = {
   hello: '/hippos/connect/hello.webp', // waving with a phone — Messenger
   call: '/hippos/connect/call.webp', // headset + laptop — book the call
   waiting: '/hippos/connect/waiting.webp', // hugging the calendar — call booked
   approved: '/hippos/connect/approved.webp', // confetti — ready to apply
   cashout: '/hippos/connect/cashout.webp', // wallet — what's the loan for
   missed: '/hippos/connect/missed.webp', // "oops" + reschedule — coming back after a rejection
   codeCopied: '/hippos/connect/code-copied.webp', // thumbs up + code card — code copied, go paste it
   connected: '/hippos/connect/connected.webp', // confetti + Messenger check — Facebook connected
   notifications: '/hippos/connect/notifications.webp', // bell ringing — turn on notifications
   whatsapp: '/hippos/connect/whatsapp.webp' // WhatsApp phone — reminders where notifications can't work
} as const;
