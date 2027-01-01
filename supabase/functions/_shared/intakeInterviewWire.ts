// Income interview: the real database and outside-world pieces behind intakeInterviewServer.ts, and the
// four entry points the existing functions call (each hook there is one line):
//   check-loan-input      → handleInterviewKind
//   preScreeningAsk       → interviewGateFor (auto-decide), interviewFollowupFor (auto-ask)
//   sendpulse-events      → handleInterviewMessage
import { toBase64 } from './base64.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { IntakeAnswers, IntakeReads } from './intakeCards.ts';
import { type Engine, type Evidence, type ExplainRead, type InterviewState } from './intakeInterview.ts';
import { hearGateOn, hearSound, realGateDeps } from './hearGate.ts';
import { loadIncomeDefinitions } from './incomeDefinitions.ts';
import { classifyAnswer, readExplanation, tryVideoAnswer, writeFollowUp, writeOpenQuestion } from './intakeInterviewAi.ts';
import type { AskedWords } from './intakeInterviewExplain.ts';
import { type Bar, type Decision, toBars } from './intakeInterviewDecide.ts';
import {
   classifyStep,
   type Deps,
   explainStep,
   finishInterview,
   followWording,
   handleMessage,
   helpNudge,
   helpTurn,
   interviewGate, interviewGateInfo,
   type Loaded,
   type MessengerState,
   messengerVideo,
   startFollowup,
   type StepRow,
   type Store,
   videoStep,
   waitVideo
} from './intakeInterviewServer.ts';
import { linkedRedFlag, loadCountedLinks } from './linkedAccounts.ts';
import { langOf, teamStepIn } from './messengerIncomeDocReply.ts';
import { aiMadeEvidence } from './preScreenLoop.ts';
import { clipMimeOf, geminiSmallJson } from './prescreenV2.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { payAnswerOn, payWaitOf } from './payAnswer.ts';

const PS_FIELDS = 'id, user_id, token, status, name, team_decision, intake_flow, intake, draft_intake, intake_reads, grade, answers, draft_answers';
type PsRow = {
   id: string;
   user_id: string | null;
   token: string;
   status: string;
   name: string | null;
   team_decision: string | null;
   intake_flow: boolean | null;
   intake: IntakeAnswers | null;
   draft_intake: IntakeAnswers | null;
   intake_reads: IntakeReads | null;
   answers: Array<{ q?: string; text?: string }> | null;
   draft_answers: Record<string, { text?: string } | null> | null;
   grade: {
      income?: { read?: Record<string, unknown> | null } | null;
      urgency?: { urgent: string | null; caps: boolean } | null;
      answers?: unknown[];
   } | null;
};

const setting = async (svc: SupabaseClient, key: string): Promise<unknown> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   try {
      return JSON.parse((data as { value?: string | null } | null)?.value ?? 'null');
   } catch {
      return null;
   }
};

/**
 * "I couldn't hear you, record again" (George, 2026-12-16), the interview's videos and the intro: on unless
 * telegram_bot_settings 'video_hear_check' is 'off'. Off = a recording with no words is taken, as before.
 */
export const hearCheckOn = async (svc: SupabaseClient): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'video_hear_check').maybeSingle();
   return String((data as { value?: string | null } | null)?.value ?? '').replace(/"/g, '').trim().toLowerCase() !== 'off';
};

/** What the existing checks already stored about this person (read, never re-run here except the linked-accounts lookup). */
const extraOf = async (svc: SupabaseClient, ps: PsRow): Promise<Partial<Evidence>> => {
   const warnings = Array.isArray(ps.grade?.income?.read?.warnings)
      ? (ps.grade!.income!.read!.warnings as unknown[]).filter((w): w is string => typeof w === 'string')
      : [];
   const linked = ps.user_id ? Boolean(linkedRedFlag(await loadCountedLinks(svc, ps.user_id).catch(() => []))) : false;
   return {
      aiMadeProof: Boolean(aiMadeEvidence(ps.grade as Parameters<typeof aiMadeEvidence>[0])),
      editedProof: warnings.some((w) => /\b(edited|altered|tampered|photoshop)/i.test(w)),
      linkedDocument: linked
   };
};

const load = async (svc: SupabaseClient, ps: PsRow | null): Promise<Loaded | null> => {
   if (!ps) return null;
   const [{ data: iv }, { data: steps }, { data: user }, extra] = await Promise.all([
      svc.from('intake_interviews').select('state, result, messenger, finished_at, help, engine, asked').eq('pre_screening_id', ps.id).maybeSingle(),
      svc
         .from('intake_interview_steps')
         .select('channel, seq, qid, kind, fact, raw, option_id, ms, video_path, retakes, server, created_at')
         .eq('pre_screening_id', ps.id)
         .order('created_at', { ascending: true }),
      ps.user_id
         ? svc.from('users').select('messenger_psid, preferred_locale, market').eq('id', ps.user_id).maybeSingle()
         : Promise.resolve({ data: null }),
      extraOf(svc, ps)
   ]);
   const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null } | null;
   const urgent = Boolean(ps.grade?.urgency);
   return {
      ps: {
         id: ps.id,
         user_id: ps.user_id,
         token: ps.token,
         status: ps.status,
         name: ps.name ?? '',
         team_decision: ps.team_decision,
         intake_flow: ps.intake_flow === true,
         answers: (ps.status === 'open' ? ps.draft_intake : (ps.intake ?? ps.draft_intake)) ?? {},
         reads: ps.intake_reads ?? {},
         job: (Array.isArray(ps.answers) ? ps.answers.find((x) => x?.q === 'job')?.text : null) ?? ps.draft_answers?.job?.text ?? null
      },
      iv:
         (iv as {
            state: InterviewState | null;
            result: Decision | null;
            messenger: MessengerState | null;
            finished_at: string | null;
            engine: Engine | null;
            asked: NonNullable<Loaded['iv']>['asked'];
         } | null) ?? null,
      steps: (steps as StepRow[] | null) ?? [],
      contact:
         u && u.market !== 'ID' ? { psid: u.messenger_psid, lang: langOf(u.preferred_locale, u.market) === 'fil' ? 'fil' : 'en' } : null,
      extra: {
         ...extra,
         accountName: ps.name,
         desperation: { ...(urgent ? { urgentMax: true } : {}), ...(extra.linkedDocument ? { linkedOrReRegistered: true } : {}) }
      }
   };
};

export const supabaseStore = (svc: SupabaseClient): Store => ({
   settings: async () => {
      const cfg = (await setting(svc, 'prescreen_config')) as { interview?: unknown } | null;
      return { on: cfg?.interview === true, bars: toBars(await setting(svc, 'interview_bars')) as readonly Bar[] };
   },
   byId: async (id) =>
      load(svc, ((await svc.from('pre_screenings').select(PS_FIELDS).eq('id', id).maybeSingle()).data as PsRow | null) ?? null),
   ownOpen: async (userId, token) =>
      /^[0-9a-f]{32}$/.test(token)
         ? load(
              svc,
              ((
                 await svc
                    .from('pre_screenings')
                    .select(PS_FIELDS)
                    .eq('token', token)
                    .eq('user_id', userId)
                    .in('status', ['open', 'sent', 'graded'])
                    .maybeSingle()
              ).data as PsRow | null) ?? null
           )
         : null,
   activeForUser: async (userId) => {
      const { data } = await svc
         .from('intake_interviews')
         .select('pre_screening_id')
         .eq('user_id', userId)
         .eq('messenger->>active', 'true')
         .order('updated_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const id = (data as { pre_screening_id?: string } | null)?.pre_screening_id;
      return id
         ? load(svc, ((await svc.from('pre_screenings').select(PS_FIELDS).eq('id', id).maybeSingle()).data as PsRow | null) ?? null)
         : null;
   },
   waitingForUser: async (userId) => {
      const { data } = await svc
         .from('intake_interviews')
         .select('pre_screening_id')
         .eq('user_id', userId)
         .not('messenger->>wait_video', 'is', null) // ->> : a cleared (JSON null) marker is SQL NULL
         .order('updated_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const id = (data as { pre_screening_id?: string } | null)?.pre_screening_id;
      return id
         ? load(svc, ((await svc.from('pre_screenings').select(PS_FIELDS).eq('id', id).maybeSingle()).data as PsRow | null) ?? null)
         : null;
   },
   payWait: async (id) => {
      const { data } = await svc.from('pre_screenings').select('wait:intake_result->pay_wait').eq('id', id).maybeSingle();
      const wait = payWaitOf((data as { wait?: unknown } | null)?.wait);
      return wait && (await payAnswerOn(svc)) ? wait : null;
   },
   family: async (userId) => {
      const [{ data: u }, { data: changes }] = await Promise.all([
         svc.from('users').select('about_kids, about_others').eq('id', userId).maybeSingle(),
         svc.from('family_changes').select('kids_was, others_was, kids, others').eq('user_id', userId).order('id', { ascending: true })
      ]);
      const row = u as { about_kids: number | null; about_others: number | null } | null;
      return row ? { said: { kids: row.about_kids, others: row.about_others }, changes } : null;
   },
   takeAi: async (id, kind) => (await svc.rpc('interview_ai_take', { p_id: id, p_kind: kind })).data === true,
   explainSave: async (id, channel, seq, explain, extra) => {
      const { data, error } = await svc.rpc('interview_explain_save', { p_id: id, p_channel: channel, p_seq: seq, p_explain: explain, p_extra: extra });
      if (error) console.warn('interview: explanation not saved', error.message);
      // Not saved = the phone goes on without it, as the replay will.
      return error || !data ? { ...explain, failed: true, pick: null, ask: null, choices: [], fix: null } : (data as ExplainRead);
   },
   askedSet: async (id, key, words) => {
      const { data, error } = await svc.rpc('interview_asked_set', { p_id: id, p_key: key, p_words: words });
      if (error) console.warn('interview: wording not saved', error.message);
      return (data as AskedWords | null) ?? words;
   },
   stepServer: async (id, channel, seq, server, pub) => {
      const { error } = await svc.rpc('interview_step_server', { p_id: id, p_channel: channel, p_seq: seq, p_server: server, p_pub: pub });
      if (error) console.warn('interview: step read not saved', error.message);
   },
   stepAdd: async (id, s) => {
      const { error } = await svc.rpc('interview_step_add', {
         p_id: id,
         p_channel: s.channel,
         p_seq: s.seq,
         p_qid: s.qid,
         p_kind: s.kind,
         p_fact: s.fact,
         p_level: s.level,
         p_raw: s.raw,
         p_option: s.option,
         p_ms: s.ms,
         p_server: s.server
      });
      if (error) console.warn('interview: step not saved', error.message);
   },
   place: async (id, state, result, steps, finished, help) => {
      const { error } = await svc.rpc('interview_place', {
         p_id: id,
         p_state: state,
         p_result: result,
         p_help: help ?? null,
         p_steps: steps,
         p_finished: finished
      });
      if (error) console.error('interview: placement not saved', error.message);
   },
   messengerSet: async (id, m) => (await svc.rpc('interview_messenger_set', { p_id: id, p_messenger: m })).data === true
});

const MAX_VIDEO_BYTES = 14 * 1024 * 1024;

export const realDeps = (svc: SupabaseClient): Deps => {
   const apiKey = Deno.env.get('DEEPSEEK_API_KEY');
   // The income_definitions setting (incomeDefinitions.ts): started now, next to the interview's own loads, and
   // read at most once a minute per instance, so the AI calls below never wait an extra round trip for it.
   const definitions = loadIncomeDefinitions(svc);
   return {
      now: () => Date.now(),
      classify: async (input) => (await classifyAnswer(input, { apiKey, incomeDefinitions: await definitions })).read,
      followUp: async (t) => writeFollowUp(t, { apiKey, incomeDefinitions: await definitions }),
      explain: async (i) => readExplanation(i, { apiKey, incomeDefinitions: await definitions }),
      openQuestion: async (i) => writeOpenQuestion(i, { apiKey, incomeDefinitions: await definitions }),
      readVideo: async (path, input) => {
         const mime = clipMimeOf(path);
         const { data: key } = await svc.rpc('gemini_api_key');
         if (!mime) return { read: null, fail: 'file' };
         if (typeof key !== 'string' || !key.trim()) return { read: null, fail: 'down' };
         const { data: blob, error } = await svc.storage.from('pre-screenings').download(path);
         // A download that fails can be a hiccup of ours (12-16: a file that was there all along).
         if (error || !blob) return { read: null, fail: 'reply' };
         if (blob.size > MAX_VIDEO_BYTES) return { read: null, fail: 'file' };
         return tryVideoAnswer(
            key.trim(),
            { ...input, file: { mime, data: toBase64(new Uint8Array(await blob.arrayBuffer())) } },
            geminiSmallJson,
            undefined,
            await definitions
         );
      },
      sendMessenger: async (psid, content) => {
         const r = await sendMessengerMessage(psid, content);
         return { ok: r.ok, reason: (r as { reason?: string }).reason };
      },
      sendTeam: async (chat, text, replyTo) => {
         await sendTelegramMessage(chat, text, { replyToMessageId: replyTo });
      },
      teamStepIn: (psid, since) => teamStepIn(svc, psid, since),
      // A week-long link for the team card ("link to watch").
      // Their last message to the Page inside 24 hours (messenger_contact_events has every contact).
      windowOpen: async (psid) => {
         const { data } = await svc
            .from('messenger_contact_events')
            .select('occurred_at')
            .eq('contact_id', psid)
            .order('occurred_at', { ascending: false })
            .limit(1)
            .maybeSingle();
         const at = (data as { occurred_at?: string } | null)?.occurred_at;
         return Boolean(at && Date.now() - Date.parse(at) < 23 * 3_600_000);
      },
      // Same limits as the reader takes (14 MB) and the photo intake's download (15 s, here 30 s for a video).
      fetchVideo: async (url) => {
         try {
            const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
            if (!res.ok) return null;
            const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
            if (!/^video\/(mp4|quicktime|webm|3gpp)$/.test(mime)) return null;
            const len = Number(res.headers.get('content-length') ?? '0');
            if (len > MAX_VIDEO_BYTES) return null;
            const bytes = new Uint8Array(await res.arrayBuffer());
            return bytes.length && bytes.length <= MAX_VIDEO_BYTES ? { bytes, mime } : null;
         } catch {
            return null;
         }
      },
      putClip: async (token, video, bytes, mime) => {
         const ext = mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4';
         const path = `${token}/interview-${video.replace(/[^a-z0-9_]/g, '')}-${crypto.randomUUID()}.${ext}`;
         const { error } = await svc.storage
            .from('pre-screenings')
            .upload(path, bytes, { contentType: mime === 'video/3gpp' ? 'video/mp4' : mime, upsert: false });
         return error ? null : path;
      },
      saveAppStep: async (token, st) => {
         const { data, error } = await svc.rpc('pre_screening_interview_save', {
            p_token: token,
            p_seq: st.seq,
            p_qid: st.qid,
            p_kind: st.kind,
            p_fact: st.fact,
            p_level: st.level,
            p_raw: null,
            p_option: null,
            p_ms: null,
            p_revised: false,
            p_video_path: st.videoPath,
            p_retakes: 0
         });
         return !error && (data as { status?: string } | null)?.status === 'saved';
      },
      resumeUrl: (token) => `https://moodeng.app/screen-interview/${token}`,
      guideUrl: (token, lang) => `https://moodeng.app/guide/history/${token}${lang === 'fil' ? '?lang=fil' : ''}`,
      videoUrl: async (path) => (await svc.storage.from('pre-screenings').createSignedUrl(path, 7 * 24 * 3600)).data?.signedUrl ?? null
   };
};

export const INTERVIEW_KINDS = new Set([
   'prescreen_interview_read',
   'prescreen_interview_video',
   'prescreen_interview_follow',
   'prescreen_interview_explain',
   'prescreen_interview_finish',
   'prescreen_interview_help',
   'prescreen_interview_wait_video'
]);
/** check-loan-input: the four interview kinds, for the caller's own open pre-screening (token + user). */
export const handleInterviewKind = async (svc: SupabaseClient, userId: string, body: Record<string, unknown>) => {
   const token = typeof body.token === 'string' ? body.token : '';
   const seq = typeof body.seq === 'number' && Number.isInteger(body.seq) ? body.seq : 0;
   const store = supabaseStore(svc);
   const deps = realDeps(svc);
   if (body.kind === 'prescreen_interview_read') return classifyStep(store, deps, userId, token, seq);
   if (body.kind === 'prescreen_interview_video')
   {
      const hears = body.hears === true && (await hearCheckOn(svc));
      // The speech AI on the sound file too, when ITS switch is on (off until the first real ones are seen).
      const gate = hears && (await hearGateOn(svc, 'video_hear_gate_interview').catch(() => false)) ? realGateDeps(svc) : null;
      return videoStep(store, deps, userId, token, seq, hears, gate ? (path) => hearSound(gate, path, null) : null);
   }
   if (body.kind === 'prescreen_interview_follow') return followWording(store, deps, userId, token, body.locale === 'fil' ? 'fil' : 'en');
   if (body.kind === 'prescreen_interview_explain')
      return explainStep(store, deps, userId, token, seq, body.locale === 'fil' ? 'fil' : 'en');
   if (body.kind === 'prescreen_interview_wait_video') return waitVideo(store, deps, userId, token);
   if (body.kind === 'prescreen_interview_help') {
      const input =
         typeof body.item === 'string' && (body.result === 'given' || body.result === 'cant' || body.result === 'later')
            ? { item: body.item, result: body.result as 'given' | 'cant' | 'later' }
            : null;
      return helpTurn(store, deps, userId, token, body.locale === 'fil' ? 'fil' : 'en', input);
   }
   return finishInterview(store, deps, userId, token);
};
/** preScreeningAsk.autoDecideOrAsk: true = the interview stops an automatic ✅ (its summary is already under the card). */
export const interviewGateFor = (svc: SupabaseClient, id: string, card: { chat: number | string; msg: number }) =>
   interviewGate(supabaseStore(svc), realDeps(svc), id, card).catch(() => false);
/**
 * The same gate with the why (asking / major flags), for the 80+ rule. A failed read carries on like
 * interviewGateFor (no stop) but marks failed, so it can never wave anything through at 80+.
 */
export const interviewGateInfoFor = (
   svc: SupabaseClient,
   id: string,
   card: { chat: number | string; msg: number },
   quiet = false
): Promise<{ stop: boolean; asking: boolean; major: string[]; failed?: boolean } | null> =>
   interviewGateInfo(supabaseStore(svc), realDeps(svc), id, card, quiet).catch(() => ({ stop: false, asking: false, major: [], failed: true }));
/** preScreeningAsk.autoAskIfWeak: true = the interview went out on Messenger instead of open questions. */
export const interviewFollowupFor = (svc: SupabaseClient, id: string, card: { chat: number | string; msg: number }) =>
   startFollowup(supabaseStore(svc), realDeps(svc), id, card).catch(() => false);
/**
 * The sweep (preScreeningSweep): one kind Messenger nudge per help round for people who stopped part-way,
 * only inside their 24-hour window. At most 20 a run. Returns the pre-screenings nudged.
 */
export const interviewHelpNudges = async (svc: SupabaseClient): Promise<string[]> => {
   try {
      const { data } = await svc
         .from('intake_interviews')
         .select('pre_screening_id, help')
         .not('help', 'is', null)
         .is('help->>closed', null)
         .order('updated_at', { ascending: true })
         .limit(20);
      const out: string[] = [];
      for (const row of (data as Array<{ pre_screening_id: string }> | null) ?? []) {
         if (await helpNudge(supabaseStore(svc), realDeps(svc), row.pre_screening_id).catch(() => false)) out.push(row.pre_screening_id);
      }
      return out;
   } catch {
      return [];
   }
};
/** sendpulse-events: true = the message was an interview answer. */
export const handleInterviewMessage = (svc: SupabaseClient, userId: string, contactId: string, text: string) =>
   handleMessage(supabaseStore(svc), realDeps(svc), userId, contactId, text).catch(() => false);
/** sendpulse-events: true = the attachment was a video for (or meant for) an interview waiting for one on Messenger. */
export const handleInterviewVideo = (svc: SupabaseClient, userId: string, contactId: string, videoUrls: string[]) =>
   messengerVideo(supabaseStore(svc), realDeps(svc), userId, contactId, videoUrls).catch(() => false);
