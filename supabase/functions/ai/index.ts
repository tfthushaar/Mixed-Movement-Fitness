// AI where it saves real effort, on the gym's key, within daily allowances.
//
// Members (through the app's AI router): understand a meal typed in their own words or shown in a
// photo, recipe ideas and the short weekly notes. Staff (dashboard): a member brief, a draft reply to
// a check-in, a program from one sentence, who needs attention today, an assessment note for the
// member, notes to prepare the day's sessions, and the studio's week for the owner.
import { admin, caller } from '../_shared/accounts.ts';
import { Problem, serve, str } from '../_shared/http.ts';

const GROQ = 'https://api.groq.com/openai/v1/chat/completions';
const TEXT_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
const VISION_MODELS = ['meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct'];

/** Requests per day. Photos cost more, so they have their own smaller allowance. */
const LIMITS = { member: 40, memberPhotos: 12, staff: 150, gym: 1500 };

const COACH = `You are an experienced, certified strength and nutrition coach helping a gym in India.
Be practical, specific and brief. Use plain words a beginner understands. Never diagnose medical
conditions: if something sounds like pain, injury, an eating disorder or a health risk, say the person
should see a doctor or physiotherapist. Use kilograms and kcal. Respond with JSON only.`;

/** For tasks that read a studio's own records: say only what the records say. */
const FACTS = `Use only the facts and numbers in the data given. Never invent prices, revenue, discounts,
history, medical details or advice the data doesn't support. If the data shows nothing worth saying, say less.
Write in plain words: never quote the data's field names.`;

interface ChatInput {
  system: string;
  user: string;
  shapeHint?: string;
  temperature?: number;
  images?: string[];
  maxTokens?: number;
}

async function groq(input: ChatInput): Promise<unknown> {
  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) throw new Problem('AI isn’t set up for this gym yet.', 503);
  const vision = (input.images?.length ?? 0) > 0;
  const content = vision
    ? [{ type: 'text', text: input.user }, ...input.images!.slice(0, 2).map((b64) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } }))]
    : input.user;
  let lastStatus = 0;
  for (const model of vision ? VISION_MODELS : TEXT_MODELS) {
    const res = await fetch(GROQ, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: input.temperature ?? 0.2,
        max_completion_tokens: input.maxTokens ?? 1800,
        response_format: { type: 'json_object' },
        ...(model.startsWith('openai/') ? { reasoning_effort: 'low' } : {}),
        messages: [
          { role: 'system', content: `${input.system}${input.shapeHint ? `\nRespond with JSON only, shaped like: ${input.shapeHint}` : ''}` },
          { role: 'user', content },
        ],
      }),
    }).catch(() => null);
    if (!res) continue;
    lastStatus = res.status;
    if (res.ok) {
      const data = await res.json();
      const text: string | undefined = data.choices?.[0]?.message?.content;
      if (!text) continue;
      try {
        return JSON.parse(text);
      } catch {
        continue;
      }
    }
    // Rate limits, a retired model or an overloaded one: try the next model.
    if (![400, 404, 413, 429, 500, 502, 503].includes(res.status)) break;
  }
  if (lastStatus === 429) throw new Problem('AI is busy right now. Try again in a minute.', 429);
  throw new Problem('AI couldn’t answer just now. Try again shortly.', 502);
}

const clip = (v: unknown, max: number) => JSON.stringify(v ?? null).slice(0, max);

/** Staff tasks: each is a fixed prompt around figures the dashboard already has on screen. */
const STAFF_TASKS: Record<string, (input: Record<string, unknown>) => ChatInput> = {
  brief: (i) => ({
    system: COACH,
    user: `Write a short brief about this gym member for their trainer, from the last few weeks of data.
Say what is going well, what needs attention, and the 1 to 3 most useful things the trainer should do next.
Member data (JSON): ${clip(i.member, 14000)}`,
    shapeHint: '{"status":"on_track|watch|off_track","headline":"one sentence","wins":["..."],"concerns":["..."],"actions":["..."]}',
    temperature: 0.3,
  }),
  checkin_reply: (i) => ({
    system: COACH,
    user: `Draft the trainer's reply to this member's weekly check-in, 60 to 140 words. Base it on THIS WEEK's
answers and numbers first (the check-in), then the longer trend. Be warm and encouraging but honest: if the
week was hard or off-plan, say so kindly, and never praise something the numbers don't show. Answer any
question they asked. End with one or two clear changes for next week. Write as the trainer
("I"), addressing the member by first name. Points the trainer wants included: ${str(i.notes, 500) || 'none'}.
Member data (JSON): ${clip(i.member, 9000)}
Check-in (JSON): ${clip(i.checkin, 4000)}`,
    shapeHint: '{"reply":"..."}',
    temperature: 0.5,
  }),
  program: (i) => ({
    system: `${COACH}
You design gym programs using common exercise names, for example "Barbell Squat", "Dumbbell Bench Press",
"Lat Pulldown", "Romanian Deadlift", "Seated Cable Row", "Plank".`,
    user: `Design a weekly gym program from this request: "${str(i.request, 600)}".
${i.member ? `About the member (JSON): ${clip(i.member, 3000)}` : ''}
Give 1 to 6 training days, each with 4 to 8 exercises. weekdays are numbers, 0 = Sunday ... 6 = Saturday.
Rest is in seconds.`,
    shapeHint:
      '{"name":"...","notes":"one or two lines on how to progress","days":[{"name":"Day name","weekdays":[1],"items":[{"exercise":"Exercise name","sets":3,"repMin":8,"repMax":12,"restS":90,"note":""}]}]}',
    temperature: 0.4,
    maxTokens: 2600,
  }),
  assessment_note: (i) => ({
    system: `${COACH}
You write the short progress note a member reads in their gym's app after an assessment. Write to the
member by first name, warm and specific, 40 to 90 words. Lead with the clearest improvement in plain
numbers ("from 8 to 12"). For seniors, say what it means in daily life (stairs, getting up, steadier).
For rehab, mention pain and movement, never promise a timeline. If something got worse, say it kindly
and what you'll do about it. No medical claims. End with one clear focus for the next weeks.
${FACTS}`,
    user: `Member: ${str(i.firstName, 40)}. Tests: ${str(i.template, 40)}. Programmes: ${clip(i.programmes, 300)}.
Health conditions: ${clip(i.conditions, 300)}. Coach's private notes: ${str(i.coachNotes, 600) || 'none'}.
Results (first = starting point, previous = last assessment, now = today; better says which way is improvement):
${clip(i.results, 4000)}`,
    shapeHint: '{"summary":"..."}',
    temperature: 0.5,
  }),
  day_prep: (i) => ({
    system: `${COACH}
You help a trainer prepare for their sessions today at a studio. For each session and each person
booked, give one short, practical line: what to watch or adjust (pain trend, health conditions,
walking aid, first session, pack nearly used up so mention renewal). Mention EMS only in an EMS
session (kind "ems"). Someone in an EMS session who is not cleared must not do EMS until a trainer
clears them: say exactly that, never an intensity. Skip people with nothing to note. Keep every line
under 18 words.
${FACTS}`,
    user: `Today's sessions with who is booked and what we know about them (JSON): ${clip(i.sessions, 14000)}`,
    shapeHint: '{"headline":"one sentence about the day","sessions":[{"time":"7:30 AM","programme":"...","notes":[{"name":"...","note":"..."}]}]}',
    temperature: 0.3,
    maxTokens: 2400,
  }),
  studio_pulse: (i) => ({
    system: `${COACH}
You advise the owner of a fitness studio in India on running the business. From the numbers, give the
4 most useful, specific observations with the action to take, most valuable first: filling empty
batches or adding sessions where there are waitlists, renewals due (money at stake), members drifting
away, no-shows, trainer workload, trial requests waiting. Use the real names, times and numbers given,
and say which period a number covers (this week or the last 28 days).
${FACTS}`,
    user: `Studio numbers (JSON): ${clip(i.stats, 14000)}`,
    shapeHint: '{"headline":"one sentence","insights":[{"title":"short","detail":"one or two sentences with numbers","action":"what to do this week"}]}',
    temperature: 0.3,
    maxTokens: 2000,
  }),
  priorities: (i) => ({
    system: COACH,
    user: `These are a gym's members with their recent numbers and the warning signs the dashboard found.
Pick up to 6 members the trainer should contact today, most important first, each with the reason in a few
words and one concrete thing to say or do. Prefer members who are slipping over ones doing fine.
${FACTS}
Members (JSON): ${clip(i.members, 16000)}`,
    shapeHint: '{"summary":"one sentence about the gym this week","people":[{"id":"member id","name":"...","reason":"...","action":"..."}]}',
    temperature: 0.3,
  }),
};

serve(async (body, req) => {
  const db = admin();
  const me = await caller(db, req);
  const task = str(body.task, 30);
  const staff = me.role === 'owner' || me.role === 'trainer';
  if (!me.gym_id) throw new Problem('Join a gym to use AI here.', 403);

  let input: ChatInput;
  let photo = false;
  if (task === 'chat') {
    // The member app's own prompts: understanding meals, recipe ideas, weekly notes.
    const images = Array.isArray(body.images) ? body.images.filter((x): x is string => typeof x === 'string' && x.length < 1_500_000) : [];
    photo = images.length > 0;
    input = {
      system: str(body.system, 6000),
      user: str(body.user, 8000),
      shapeHint: str(body.shapeHint, 2000),
      temperature: typeof body.temperature === 'number' ? Math.min(1, Math.max(0, body.temperature)) : 0.1,
      images,
    };
    if (!input.system || !input.user) throw new Problem('Nothing to ask.');
  } else if (STAFF_TASKS[task]) {
    if (!staff) throw new Problem('Only gym staff can use this.', 403);
    input = STAFF_TASKS[task]((body.input ?? {}) as Record<string, unknown>);
  } else {
    throw new Problem('Unknown AI task.');
  }

  const keys = [`user:${me.id}`, `gym:${me.gym_id}`];
  const limits = [staff ? LIMITS.staff : LIMITS.member, LIMITS.gym];
  if (photo) {
    keys.push(`photo:${me.id}`);
    limits.push(LIMITS.memberPhotos);
  }
  const { data: allowed, error } = await db.rpc('ai_take', { keys, limits });
  if (error) throw error;
  if (!allowed) {
    throw new Problem(photo ? 'You’ve used today’s photo logs. Type the meal instead, or try again tomorrow.' : 'You’ve reached today’s AI limit. It resets at midnight.', 429);
  }

  const result = await groq(input);
  // The member app reads the model's JSON as text, the way its own providers return it.
  return task === 'chat' ? { text: JSON.stringify(result) } : { result };
});
