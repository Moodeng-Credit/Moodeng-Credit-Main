// Something stopped the video questions (VideoAnswersStep.tsx): what happened, and the one thing to do. One card per
// failure. RULE (George, 2026-12-22, docs/VIDEO_RULE.md): we need the video, so every card asks for one
// (allow it, record again, their camera app, the real browser) and none of these words hints at another way. Typing, for a
// camera that really fails, is a last link under the card, where the step offers it. Pure.
// FIL: native check, all of it.
import type { InAppBrowserInfo } from '@/lib/inAppBrowser';
import type { VideoLanguage } from '@/lib/videoQuestions';

export type VideoFaultId =
   | 'mic'
   | 'camera'
   | 'both'
   | 'ask'
   | 'phone'
   | 'busy'
   | 'slow'
   | 'broken'
   | 'no_camera'
   | 'no_recorder'
   | 'camera_app'
   | 'silent'
   | 'unclear'
   | 'too_big'
   | 'not_sent'
   | 'offline'
   | 'no_question'
   | 'signin';

const HIPPO = {
   off: '/hippos/film/camera-first.webp',
   door: '/hippos/film/door-still.webp',
   tripod: '/hippos/film/camera-still.webp',
   phone: '/hippos/prescreen/jobvideo.webp',
   headset: '/hippos/hippo-headset.webp',
   clock: '/hippos/prescreen/timesup.webp',
   plug: '/hippos/film/plug-still.webp'
} as const;

type Words = { title: string; send: string };
const FAULTS: Record<VideoFaultId, { picture: string; en: Words; fil: Words }> = {
   mic: {
      picture: HIPPO.headset,
      en: { title: 'Your microphone is blocked', send: 'Allow it, then tap Try again.' },
      fil: { title: 'Naka-block ang microphone mo', send: 'Payagan ito, tapos i-tap ang Subukan ulit.' }
   },
   camera: {
      picture: HIPPO.off,
      en: { title: 'Your camera is blocked', send: 'Allow it, then tap Try again.' },
      fil: { title: 'Naka-block ang camera mo', send: 'Payagan ito, tapos i-tap ang Subukan ulit.' }
   },
   both: {
      picture: HIPPO.off,
      en: { title: 'Your camera and microphone are blocked', send: 'Allow them, then tap Try again.' },
      fil: { title: 'Naka-block ang camera at microphone mo', send: 'Payagan ang dalawa, tapos i-tap ang Subukan ulit.' }
   },
   ask: {
      picture: HIPPO.off,
      en: { title: 'We need your camera and microphone', send: 'Tap Try again. When your phone asks, tap Allow.' },
      fil: { title: 'Kailangan ang camera at microphone mo', send: 'I-tap ang Subukan ulit. Kapag nagtanong ang phone, i-tap ang Allow.' }
   },
   phone: {
      picture: HIPPO.off,
      en: { title: 'Your phone blocks the camera or microphone', send: 'Allow both, then tap Try again.' },
      fil: { title: 'Bina-block ng phone ang camera o microphone', send: 'Payagan ang dalawa, tapos i-tap ang Subukan ulit.' }
   },
   busy: {
      picture: HIPPO.tripod,
      en: { title: 'Another app is using your camera', send: 'Close your other apps, then tap Try again.' },
      fil: { title: 'Ginagamit ng ibang app ang camera mo', send: 'Isara ang ibang app, tapos i-tap ang Subukan ulit.' }
   },
   slow: {
      picture: HIPPO.tripod,
      en: { title: 'Your camera took too long to open', send: 'Close your other apps, then tap Try again.' },
      fil: { title: 'Ang tagal bumukas ng camera mo', send: 'Isara ang ibang app, tapos i-tap ang Subukan ulit.' }
   },
   broken: {
      picture: HIPPO.tripod,
      en: { title: 'The recording stopped', send: 'Tap Try again and answer once more.' },
      fil: { title: 'Huminto ang recording', send: 'I-tap ang Subukan ulit at sumagot muli.' }
   },
   no_camera: {
      picture: HIPPO.phone,
      en: {
         title: 'We found no camera here',
         send: 'Use your camera app. No camera on this one? Sign in to moodeng.app on another phone.'
      },
      fil: {
         title: 'Wala kaming nakitang camera dito',
         send: 'Gamitin ang camera app mo. Walang camera? Mag-sign in sa moodeng.app gamit ang ibang phone.'
      }
   },
   no_recorder: {
      picture: HIPPO.phone,
      en: { title: 'This page can’t record here', send: 'Your camera app can. See your question first, then record.' },
      fil: { title: 'Hindi makapag-record ang page na ito', send: 'Kaya ng camera app mo. Tingnan muna ang tanong, tapos mag-record.' }
   },
   camera_app: {
      picture: HIPPO.phone,
      en: {
         title: 'Your camera app did not open',
         send: 'Open this page in your browser and record there. Your answers so far are saved.'
      },
      fil: {
         title: 'Hindi bumukas ang camera app mo',
         send: 'Buksan ang page sa browser mo at doon mag-record. Naka-save ang mga sagot mo.'
      }
   },
   silent: {
      picture: HIPPO.headset,
      en: { title: 'We could not hear you', send: 'Record again, with the phone closer to your mouth.' },
      fil: { title: 'Hindi ka namin marinig', send: 'Mag-record ulit, mas malapit ang phone sa bibig mo.' }
   },
   unclear: {
      picture: HIPPO.headset,
      en: { title: 'Your voice is not clear', send: 'Go somewhere quiet and record again, with the phone close.' },
      fil: { title: 'Hindi malinaw ang boses mo', send: 'Pumunta sa tahimik na lugar at mag-record ulit nang malapit ang phone.' }
   },
   too_big: {
      picture: HIPPO.clock,
      en: { title: 'That video is too long', send: 'Record it again, under 30 seconds.' },
      fil: { title: 'Masyadong mahaba ang video', send: 'Mag-record ulit, hanggang 30 segundo lang.' }
   },
   not_sent: {
      picture: HIPPO.plug,
      en: { title: 'Your video did not send', send: 'It is still here. Keep this page open and send it again.' },
      fil: { title: 'Hindi naipadala ang video mo', send: 'Nandito pa ito. Huwag isara ang page at ipadala ulit.' }
   },
   offline: {
      picture: HIPPO.plug,
      en: { title: 'You have no signal', send: 'Your video is still here. Send it again when your signal is back.' },
      fil: { title: 'Wala kang signal', send: 'Nandito pa ang video mo. Ipadala ulit kapag may signal na.' }
   },
   no_question: {
      picture: HIPPO.plug,
      en: { title: 'Your question did not load', send: 'Check your signal, then tap Try again.' },
      fil: { title: 'Hindi nag-load ang tanong mo', send: 'I-check ang signal mo, tapos i-tap ang Subukan ulit.' }
   },
   signin: {
      picture: HIPPO.door,
      en: { title: 'You are signed out', send: 'Sign in, then come back here and send your video.' },
      fil: { title: 'Naka-sign out ka', send: 'Mag-sign in, tapos bumalik dito at ipadala ang video mo.' }
   }
};
export const videoFault = (id: VideoFaultId, lang: VideoLanguage): Words & { picture: string } => ({
   picture: FAULTS[id].picture,
   ...FAULTS[id][lang]
});
export const VIDEO_FAULT_IDS = Object.keys(FAULTS) as VideoFaultId[];

/** What the browser says about one permission ('unknown' = it does not tell: Facebook's browser, older iPhones). */
export type Allowed = 'granted' | 'denied' | 'prompt' | 'unknown';
/**
 * They said no, or the phone did: the browser reports both the same way, so which one it was comes from its two
 * permissions. Both allowed for this page and still refused = the phone keeps them from the browser itself. Pure.
 */
export const deniedFault = (camera: Allowed, mic: Allowed): VideoFaultId => {
   if (camera === 'denied' && mic !== 'denied') return mic === 'unknown' ? 'both' : 'camera';
   if (mic === 'denied' && camera !== 'denied') return camera === 'unknown' ? 'both' : 'mic';
   if (camera === 'granted' && mic === 'granted') return 'phone';
   if (camera !== 'denied' && (camera === 'prompt' || mic === 'prompt')) return 'ask';
   return 'both';
};
/** Never throws; asks nothing of the person. */
export const readAllowed = async (name: 'camera' | 'microphone'): Promise<Allowed> => {
   try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
   } catch {
      return 'unknown';
   }
};

type Where = Pick<InAppBrowserInfo, 'isInApp' | 'os' | 'appName'>;
/**
 * The taps that allow it, on this phone: where it starts (their language), then the phone's own menu words (never
 * translated). null = we do not know this browser's menu, or there is nothing to allow. Pure.
 */
export const allowTaps = (id: VideoFaultId, where: Where, ua: string, lang: VideoLanguage): { start: string; menu: string[] } | null => {
   const what = id === 'mic' ? 'Microphone' : id === 'camera' || id === 'camera_app' ? 'Camera' : 'Camera + Microphone';
   if (!['mic', 'camera', 'both', 'phone', 'camera_app'].includes(id)) return null;
   const settings = lang === 'fil' ? 'Sa phone mo:' : 'On your phone:';
   const page = lang === 'fil' ? 'I-tap ang icon sa tabi ng address sa taas:' : 'Tap the icon beside the address at the top:';
   const app = where.isInApp ? where.appName : /CriOS|Chrome/i.test(ua) ? 'Chrome' : null;
   if (where.isInApp && !app) return null;
   if (where.os === 'android') {
      if (where.isInApp || id === 'phone' || id === 'camera_app')
         return app ? { start: settings, menu: ['Settings', 'Apps', app, 'Permissions', what, 'Allow'] } : null;
      return { start: page, menu: ['Permissions', what, 'Allow'] };
   }
   if (where.os === 'ios') {
      if (where.isInApp || app) return { start: settings, menu: ['Settings', 'Apps', app ?? 'Safari', what] };
      if (id === 'phone' || id === 'camera_app') return { start: settings, menu: ['Settings', 'Apps', 'Safari', what, 'Allow'] };
      return { start: page, menu: ['Website Settings', what, 'Allow'] };
   }
   return null;
};
