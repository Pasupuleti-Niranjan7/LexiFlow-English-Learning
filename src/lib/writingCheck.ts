// Local Writing Checker: rule-based, no network, no dependencies.
//
// Every issue points at an exact character span. A suggestion is only a
// replacement for that span, so applying one issue never touches other text.
// Rules are graded:
//   certain  - the pattern is almost never correct English.
//   likely   - usually a mistake; the learner should check the context.
//   possible - a hint only. No automatic replacement is offered.
// Text inside double quotation marks is ignored by every rule, so quoted
// speech and dialogue are not corrected.

export type Confidence = 'certain' | 'likely' | 'possible';
export type WritingCategory = 'Grammar' | 'Word choice' | 'Punctuation' | 'Capitalisation' | 'Spelling' | 'Sentence structure' | 'Style';
/** A mistake is a probable error. A style suggestion is optional and never required. */
export type IssueKind = 'mistake' | 'style';

export type WritingExample = { wrong: string; right: string };

export type WritingIssue = {
  id: string;
  ruleId: string;
  category: WritingCategory;
  kind: IssueKind;
  topic: string;
  start: number;
  end: number;
  original: string;
  /** Replacement for the span, or null when the checker cannot safely propose one. */
  suggestion: string | null;
  confidence: Confidence;
  explanation: string;
  concept: string;
  example: WritingExample | null;
  sentence: string;
};

type Ctx = { text: string; masked: string };
type Hit = { start: number; end: number; suggestion: string | null };
/** Returns the replacement, null for "no automatic fix", or false to reject the match. */
type Pick = (orig: string, m: RegExpExecArray, start: number, ctx: Ctx) => string | null | false;

type RuleBase = {
  id: string;
  category: WritingCategory;
  kind?: IssueKind;
  topic: string;
  concept: string;
  confidence: Confidence;
  explanation: string | ((orig: string, suggestion: string | null) => string);
  example: WritingExample | null;
};
type RuleDef = RuleBase & { find: (ctx: Ctx) => Hit[] };

const CONFIDENCE_RANK: Record<Confidence, number> = { certain: 0, likely: 1, possible: 2 };

/** Replaces the text inside straight or curly double quotes with a neutral character (same length). */
export function maskQuoted(text: string): string {
  return text.replace(/"[^"\n]*"|“[^”\n]*”/g, quote => quote[0] + '\u0001'.repeat(quote.length - 2) + quote[quote.length - 1]);
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+|\b[A-Za-z0-9-]+\.(?:com|org|net|edu|gov|io|co\.uk|in)\b\S*/g;
const ABBREVIATION_DOTS = /\b(?:e\.g|i\.e|a\.m|p\.m|etc|vs|approx|Mr|Mrs|Ms|Dr|St|Jr|Sr|fig|vol|pp|dept|est|inc|ltd|Co|No)\./g;

/**
 * Text used for matching: quotes, URLs, and abbreviation full stops are neutralised
 * (same length), so sentence splitting and word rules ignore them.
 */
export function maskForRules(text: string): string {
  let masked = maskQuoted(text).replace(URL_PATTERN, url => '\u0002'.repeat(url.length));
  masked = masked.replace(ABBREVIATION_DOTS, abbr => abbr.slice(0, -1) + '\u0002');
  return masked;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function alternation(words: readonly string[]): string {
  return [...new Set(words)].sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
}

function run(pattern: string, flags: string, source: string): RegExpExecArray[] {
  const re = new RegExp(pattern, flags.includes('g') ? flags : `${flags}g`);
  const out: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    out.push(m);
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

/** Pattern is PREFIX(?=(TARGET)): the hit covers only group 1, which follows the prefix. */
function targetHits(pattern: string, flags: string, ctx: Ctx, pick: Pick): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(pattern, flags, ctx.masked)) {
    const target = m[1];
    if (!target) continue;
    const start = m.index + m[0].length;
    const end = start + target.length;
    const suggestion = pick(ctx.text.slice(start, end), m, start, ctx);
    if (suggestion === false) continue;
    hits.push({ start, end, suggestion });
  }
  return hits;
}

/** The hit covers the whole match. */
function matchHits(pattern: string, flags: string, ctx: Ctx, pick: Pick): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(pattern, flags, ctx.masked)) {
    const start = m.index;
    const end = start + m[0].length;
    const suggestion = pick(ctx.text.slice(start, end), m, start, ctx);
    if (suggestion === false) continue;
    hits.push({ start, end, suggestion });
  }
  return hits;
}

function keepCase(orig: string, replacement: string): string {
  if (!replacement || !orig) return replacement;
  const first = orig.charAt(0);
  if (first !== first.toLowerCase()) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

const to = (replacement: string): Pick => orig => keepCase(orig, replacement);
const exact = (replacement: string): Pick => () => replacement;
const drop: Pick = () => '';

function rule(base: RuleBase, find: (ctx: Ctx) => Hit[]): RuleDef {
  return { ...base, find };
}

// ---------------------------------------------------------------------------
// Verb table (regular and irregular forms used by the grammar rules).
// Columns: base, third-person singular, past simple, past participle, -ing.
// ---------------------------------------------------------------------------

type VerbForms = { base: string; s: string; past: string; pp: string; ing: string };

const VERB_ROWS: [string, string, string, string, string][] = [
  ['go', 'goes', 'went', 'gone', 'going'], ['do', 'does', 'did', 'done', 'doing'], ['have', 'has', 'had', 'had', 'having'],
  ['make', 'makes', 'made', 'made', 'making'], ['take', 'takes', 'took', 'taken', 'taking'], ['come', 'comes', 'came', 'come', 'coming'],
  ['get', 'gets', 'got', 'got', 'getting'], ['give', 'gives', 'gave', 'given', 'giving'], ['know', 'knows', 'knew', 'known', 'knowing'],
  ['think', 'thinks', 'thought', 'thought', 'thinking'], ['see', 'sees', 'saw', 'seen', 'seeing'], ['say', 'says', 'said', 'said', 'saying'],
  ['tell', 'tells', 'told', 'told', 'telling'], ['find', 'finds', 'found', 'found', 'finding'], ['buy', 'buys', 'bought', 'bought', 'buying'],
  ['bring', 'brings', 'brought', 'brought', 'bringing'], ['write', 'writes', 'wrote', 'written', 'writing'], ['read', 'reads', 'read', 'read', 'reading'],
  ['work', 'works', 'worked', 'worked', 'working'], ['play', 'plays', 'played', 'played', 'playing'], ['want', 'wants', 'wanted', 'wanted', 'wanting'],
  ['need', 'needs', 'needed', 'needed', 'needing'], ['like', 'likes', 'liked', 'liked', 'liking'], ['look', 'looks', 'looked', 'looked', 'looking'],
  ['help', 'helps', 'helped', 'helped', 'helping'], ['try', 'tries', 'tried', 'tried', 'trying'], ['study', 'studies', 'studied', 'studied', 'studying'],
  ['live', 'lives', 'lived', 'lived', 'living'], ['eat', 'eats', 'ate', 'eaten', 'eating'], ['watch', 'watches', 'watched', 'watched', 'watching'],
  ['walk', 'walks', 'walked', 'walked', 'walking'], ['call', 'calls', 'called', 'called', 'calling'], ['start', 'starts', 'started', 'started', 'starting'],
  ['open', 'opens', 'opened', 'opened', 'opening'], ['close', 'closes', 'closed', 'closed', 'closing'], ['show', 'shows', 'showed', 'shown', 'showing'],
  ['feel', 'feels', 'felt', 'felt', 'feeling'], ['leave', 'leaves', 'left', 'left', 'leaving'], ['keep', 'keeps', 'kept', 'kept', 'keeping'],
  ['meet', 'meets', 'met', 'met', 'meeting'], ['run', 'runs', 'ran', 'run', 'running'], ['begin', 'begins', 'began', 'begun', 'beginning'],
  ['speak', 'speaks', 'spoke', 'spoken', 'speaking'], ['teach', 'teaches', 'taught', 'taught', 'teaching'],
  ['understand', 'understands', 'understood', 'understood', 'understanding'], ['send', 'sends', 'sent', 'sent', 'sending'],
  ['pay', 'pays', 'paid', 'paid', 'paying'], ['sell', 'sells', 'sold', 'sold', 'selling'], ['drive', 'drives', 'drove', 'driven', 'driving'],
  ['wake', 'wakes', 'woke', 'woken', 'waking'], ['learn', 'learns', 'learned', 'learned', 'learning'],
  ['forget', 'forgets', 'forgot', 'forgotten', 'forgetting'], ['choose', 'chooses', 'chose', 'chosen', 'choosing'],
  ['break', 'breaks', 'broke', 'broken', 'breaking'], ['hear', 'hears', 'heard', 'heard', 'hearing'], ['cook', 'cooks', 'cooked', 'cooked', 'cooking'],
  ['arrive', 'arrives', 'arrived', 'arrived', 'arriving'], ['happen', 'happens', 'happened', 'happened', 'happening'],
  ['stay', 'stays', 'stayed', 'stayed', 'staying'], ['move', 'moves', 'moved', 'moved', 'moving'], ['visit', 'visits', 'visited', 'visited', 'visiting'],
  ['finish', 'finishes', 'finished', 'finished', 'finishing'], ['enjoy', 'enjoys', 'enjoyed', 'enjoyed', 'enjoying'],
  ['agree', 'agrees', 'agreed', 'agreed', 'agreeing'], ['decide', 'decides', 'decided', 'decided', 'deciding'],
  ['ask', 'asks', 'asked', 'asked', 'asking'], ['wait', 'waits', 'waited', 'waited', 'waiting'], ['hope', 'hopes', 'hoped', 'hoped', 'hoping'],
  ['believe', 'believes', 'believed', 'believed', 'believing'], ['remember', 'remembers', 'remembered', 'remembered', 'remembering'],
  ['put', 'puts', 'put', 'put', 'putting'], ['cut', 'cuts', 'cut', 'cut', 'cutting'], ['set', 'sets', 'set', 'set', 'setting'],
];

const VERBS: VerbForms[] = VERB_ROWS.map(([base, s, past, pp, ing]) => ({ base, s, past, pp, ing }));
const VERB_BY_BASE = new Map(VERBS.map(v => [v.base, v] as const));

/** Any non-base form (third person, past, participle) mapped to its verb. First entry wins on clashes. */
const VERB_BY_FORM = new Map<string, VerbForms>();
for (const verb of VERBS) {
  for (const form of [verb.s, verb.past, verb.pp]) {
    if (form !== verb.base && !VERB_BY_FORM.has(form)) VERB_BY_FORM.set(form, verb);
  }
}

// Verbs whose base form equals a past form (read, put, cut, set). Excluded where a past form is required.
const HAS_DISTINCT_PAST = VERBS.filter(v => v.past !== v.base);
// Past forms that are also common nouns or directions. Excluded from the infinitive rule ("to left").
const AMBIGUOUS_PAST = new Set(['left', 'saw', 'found', 'felt', 'lived', 'met', 'set']);
// Bases that are also nouns or adjectives. Excluded from the "is + -ing" rule ("This is work").
const AMBIGUOUS_BASE = new Set(['work', 'play', 'study', 'walk', 'look', 'move', 'break', 'need', 'help', 'call', 'start', 'visit',
  'finish', 'cook', 'stay', 'try', 'wake', 'hope', 'ask', 'wait', 'open', 'close', 'meet', 'feel', 'like', 'hear', 'learn', 'drive',
  'run', 'put', 'cut', 'set', 'read']);

const BASE_ALT = alternation(VERBS.map(v => v.base));
const THIRD_ALT = alternation(VERBS.map(v => v.s));
const PAST_ALT = alternation(HAS_DISTINCT_PAST.map(v => v.past));
const NON_BASE_ALT = alternation(VERBS.flatMap(v => [v.s, v.past, v.pp]).filter(f => !VERB_BY_BASE.has(f) || VERB_BY_BASE.get(f)?.base !== f));
const DISTINCT_PAST_BASE_ALT = alternation(HAS_DISTINCT_PAST.map(v => v.base));
const PAST_NOT_AMBIGUOUS_ALT = alternation(HAS_DISTINCT_PAST.map(v => v.past).filter(p => !AMBIGUOUS_PAST.has(p)));
const ING_ALT = alternation(VERBS.map(v => v.base).filter(b => !AMBIGUOUS_BASE.has(b)));
const END = String.raw`(?![\w'’-])`;

const OBJECT_VERB_BEFORE = /\b(let|lets|make|makes|made|help|helps|helped|watch|watched|see|saw|seen|hear|heard|bring|brought|keep|kept|leave|left|find|found|get|got|have|had|feel|felt|notice|noticed|need|needed|want|wanted|like|liked|love|loved|tell|told|ask|asked)\s*$/i;
/** Text that makes the following subject a question or negative subject (“Does he work?”), not a verb error. */
const AUXILIARY_BEFORE = /(?:\b(?:do|does|did|will|would|can|could|should|must|may|might|shall|to|let)|n['’]t|\bnot)\s*$/i;
const SUBJUNCTIVE_BEFORE = /\b(if|as if|as though|though|wish|wished|wishes|suppose|supposing|imagine|imagined|unless)\s*$/i;

// ---------------------------------------------------------------------------
// Dictionaries
// ---------------------------------------------------------------------------

const SPELLING: Record<string, string> = {
  definately: 'definitely', recieve: 'receive', seperate: 'separate', occured: 'occurred', untill: 'until', becuase: 'because',
  thier: 'their', wich: 'which', goverment: 'government', enviroment: 'environment', accomodate: 'accommodate', begining: 'beginning',
  beleive: 'believe', succesful: 'successful', adress: 'address', tommorow: 'tomorrow', langauge: 'language', grammer: 'grammar',
  writting: 'writing', studing: 'studying', wierd: 'weird', freind: 'friend',
  neccessary: 'necessary', occassion: 'occasion', publically: 'publicly', tounge: 'tongue', existance: 'existence',
  informations: 'information', advices: 'advice', furnitures: 'furniture', equipments: 'equipment', homeworks: 'homework',
  knowledges: 'knowledge', researchs: 'research',
};

/** Past forms that are regularised but not standard English. */
const OVERREGULAR: Record<string, string> = {
  gived: 'gave', knowed: 'knew', buyed: 'bought', catched: 'caught', teached: 'taught', throwed: 'threw', runned: 'ran',
  writed: 'wrote', eated: 'ate', comed: 'came', goed: 'went', drinked: 'drank', begined: 'began', breaked: 'broke',
  taked: 'took', maked: 'made', sleeped: 'slept',
};

/** Short adjectives: base → [comparative, superlative]. “more/most” with these is a double form. */
const SHORT_ADJ: Record<string, [string, string]> = {
  happy: ['happier', 'happiest'], easy: ['easier', 'easiest'], busy: ['busier', 'busiest'], lazy: ['lazier', 'laziest'],
  pretty: ['prettier', 'prettiest'], funny: ['funnier', 'funniest'], heavy: ['heavier', 'heaviest'], early: ['earlier', 'earliest'],
  angry: ['angrier', 'angriest'], crazy: ['crazier', 'craziest'], silly: ['sillier', 'silliest'], tiny: ['tinier', 'tiniest'],
  big: ['bigger', 'biggest'], hot: ['hotter', 'hottest'], fat: ['fatter', 'fattest'], thin: ['thinner', 'thinnest'],
  sad: ['sadder', 'saddest'], fast: ['faster', 'fastest'], tall: ['taller', 'tallest'], small: ['smaller', 'smallest'],
  cold: ['colder', 'coldest'], cheap: ['cheaper', 'cheapest'], clean: ['cleaner', 'cleanest'],
};

function shortAdjectiveForm(orig: string): string {
  const [word, adj] = orig.trim().split(/\s+/);
  const forms = SHORT_ADJ[adj.toLowerCase()];
  return /^most$/i.test(word) ? forms[1] : forms[0];
}

/** Optional, meaning-preserving shortenings. Shown only as style suggestions. */
const WORDY: Record<string, string> = {
  'in order to': 'to', 'due to the fact that': 'because', 'in spite of the fact that': 'although',
  'at this point in time': 'now', 'at the present time': 'now', 'in the event that': 'if', 'each and every': 'every',
  'for the purpose of': 'for', 'has the ability to': 'can', 'a large number of': 'many', 'end result': 'result',
  'past history': 'history',
};

const SUBORDINATORS = new Set(['because', 'although', 'though', 'when', 'while', 'if', 'since', 'unless', 'whereas']);
const INTERJECTIONS = new Set(['yes', 'no', 'ok', 'okay', 'thanks', 'thank', 'hello', 'hi', 'hey', 'sure', 'please', 'wow', 'cool',
  'great', 'sorry', 'bye', 'goodbye', 'fine', 'right', 'well', 'really', 'indeed', 'absolutely', 'definitely', 'certainly', 'maybe',
  'why', 'what', 'where', 'who', 'how', 'when', 'stop', 'go', 'look', 'wait', 'help', 'congratulations', 'welcome', 'nice', 'perfect',
  'exactly', 'yep', 'nope', 'again', 'never', 'always', 'today', 'tomorrow', 'yesterday', 'honestly', 'finally']);

const ARTICLE_NEXT_FUNCTION = new Set(['is', 'are', 'was', 'were', 'be', 'been', 'am', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at',
  'for', 'with', 'by', 'from', 'as', 'if', 'it', 'i', 'he', 'she', 'we', 'they', 'you', 'this', 'that', 'these', 'those', 'my', 'your',
  'his', 'her', 'our', 'their', 'its', 'the', 'a', 'an', 'not', 'no', 'do', 'does', 'did', 'has', 'have', 'had', 'will', 'would', 'can',
  'could', 'should', 'must', 'may', 'might', 'so', 'than', 'then', 'when', 'where', 'which', 'who', 'what', 'how', 'why', 'more', 'most',
  'very', 'too', 'also', 'just', 'only', 'some', 'any', 'each', 'every', 'all', 'both', 'few', 'many', 'much', 'several', 'other', 'lot', 'little', 'bit']);
const ARTICLE_SILENT_H = new Set(['hour', 'hours', 'honest', 'honestly', 'honor', 'honour', 'honorable', 'honourable', 'heir', 'heirs', 'honesty']);
const ARTICLE_EITHER = new Set(['historic', 'historical', 'herb', 'hotel', 'hypothesis', 'hereditary', 'hospital']);
const ARTICLE_CONSONANT_SOUND = /^(uni|use|usu|usa|usage|ura|ure|uri|uti|ute|uto|utop|eu|one|once|ewe|uk)/i;
const REPEAT_OK = new Set(['that', 'had', 'bye', 'ha', 'so', 'very', 'no', 'well', 'long', 'knock', 'night', 'far', 'much', 'many', 'more', 'hi', 'yes', 'oh', 'ho']);

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const RULES: RuleDef[] = [
  // ----- Subject–verb agreement and verb forms -----
  rule({ id: 'sva-3sg', category: 'Grammar', topic: 'Subject–verb agreement', concept: 'Present Simple: third person',
    confidence: 'certain', example: { wrong: 'She go to college every day.', right: 'She goes to college every day.' },
    explanation: orig => `With he, she, or it, the present simple verb takes -s or -es. Use “${verbFormHint(orig, 's')}”.` },
    ctx => targetHits(String.raw`\b(?:he|she|it)[ \t]+(?:(?:always|often|usually|never|sometimes|also|really|rarely|seldom|still|just|only)[ \t]+)?(?=(${DISTINCT_PAST_BASE_ALT})${END})`, 'i', ctx, (orig, m, start, c) => {
      const lead = m[0].trim().toLowerCase();
      const before = c.text.slice(0, m.index);
      if (lead === 'it' && OBJECT_VERB_BEFORE.test(before)) return false;
      if (AUXILIARY_BEFORE.test(before)) return false;
      return VERB_BY_BASE.get(orig.toLowerCase())?.s ?? false;
    })),
  rule({ id: 'sva-plural-3sg', category: 'Grammar', topic: 'Subject–verb agreement', concept: 'Present Simple: I, you, we, they',
    confidence: 'certain', example: { wrong: 'They goes home.', right: 'They go home.' },
    explanation: 'With I, you, we, or they, use the base form of the verb, without -s or -es.' },
    ctx => targetHits(String.raw`\b(?:I|you|we|they)[ \t]+(?=(${THIRD_ALT})${END})`, 'i', ctx, orig => VERB_BY_FORM.get(orig.toLowerCase())?.base ?? false)),
  rule({ id: 'be-agreement', category: 'Grammar', topic: 'Subject–verb agreement', concept: 'The verb “to be”',
    confidence: 'certain', example: { wrong: 'I is happy.', right: 'I am happy.' },
    explanation: (orig, sugg) => `The verb “to be” must match its subject. Use “${sugg ?? ''}” here.` },
    ctx => [
      ...targetHits(String.raw`\bI[ \t]+(?=(is|are)${END})`, 'i', ctx, () => 'am'),
      ...targetHits(String.raw`\b(?:you|we|they)[ \t]+(?=(is)${END})`, 'i', ctx, () => 'are'),
      ...targetHits(String.raw`\bI[ \t]+(?=(were)${END})`, 'i', ctx, (orig, m, start, c) => (SUBJUNCTIVE_BEFORE.test(c.text.slice(0, m.index)) ? false : 'was')),
      ...targetHits(String.raw`\b(?:you|we|they)[ \t]+(?=(was)${END})`, 'i', ctx, () => 'were'),
      ...targetHits(String.raw`\b(?:we|they)[ \t]+(?=(was)${END})`, 'i', ctx, () => 'were'),
      ...targetHits(String.raw`\byou[ \t]+(?=(was)${END})`, 'i', ctx, () => 'were'),
      ...targetHits(String.raw`\b(?:he|she|it)[ \t]+(?=(are)${END})`, 'i', ctx, () => 'is'),
      ...targetHits(String.raw`\b(?:he|she|it)[ \t]+(?=(were)${END})`, 'i', ctx, (orig, m, start, c) => (SUBJUNCTIVE_BEFORE.test(c.text.slice(0, m.index)) ? false : 'was')),
      ...targetHits(String.raw`\b(?:these|those|both|many|several)[ \t]+(?=(is|was)${END})`, 'i', ctx, orig => (orig.toLowerCase() === 'is' ? 'are' : 'were')),
      ...targetHits(String.raw`\b(?:everyone|everybody|nobody|someone|somebody|anyone|anybody)[ \t]+(?=(are|were)${END})`, 'i', ctx, orig => (orig.toLowerCase() === 'are' ? 'is' : 'was')),
      ...targetHits(String.raw`\bthere[ \t]+(?=(is)[ \t]+(?:many|several|two|three|four|five|six|seven|eight|nine|ten|hundreds|thousands|a few)${END})`, 'i', ctx, () => 'are'),
    ]),
  rule({ id: 'has-agreement', category: 'Grammar', topic: 'Subject–verb agreement', concept: 'Have and has',
    confidence: 'certain', example: { wrong: 'He have a car.', right: 'He has a car.' },
    explanation: 'Use “has” with he, she, it, and singular nouns; use “have” with I, you, we, and they.' },
    ctx => [
      ...targetHits(String.raw`\b(?:I|you|we|they)[ \t]+(?=(has)${END})`, 'i', ctx, to('have')),
      ...targetHits(String.raw`\b(?:he|she|it)[ \t]+(?=(don['’]t|do not)${END})`, 'i', ctx, orig => (orig.toLowerCase() === 'do not' ? 'does not' : keepCase(orig, "doesn't"))),
      ...targetHits(String.raw`\b(?:I|you|we|they)[ \t]+(?=(doesn['’]t|does not)${END})`, 'i', ctx, orig => (orig.toLowerCase() === 'does not' ? 'do not' : keepCase(orig, "don't"))),
      ...targetHits(String.raw`\b(?:he|she|it)[ \t]+(?=(have)${END})`, 'i', ctx, (orig, m, start, c) => (AUXILIARY_BEFORE.test(c.text.slice(0, m.index)) ? false : 'has')),
      ...targetHits(String.raw`\b(?:I|you|we|they)[ \t]+(?=(has)${END})`, 'i', ctx, to('have')),
      ...targetHits(String.raw`\b(?:everyone|everybody|nobody|someone|somebody|anyone|anybody)[ \t]+(?=(have)${END})`, 'i', ctx, to('has')),
    ]),
  rule({ id: 'do-aux-form', category: 'Grammar', topic: 'Verb form after do / does / did', concept: 'Questions and negatives: auxiliary + base verb',
    confidence: 'certain', example: { wrong: 'She did not went home.', right: 'She did not go home.' },
    explanation: (orig, sugg) => `After do, does, or did (including don’t, doesn’t, and didn’t), use the base form of the verb: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?:did not|didn['’]t|did|does not|doesn['’]t|does|do not|don['’]t|do)[ \t]+(?:(?:I|you|he|she|it|we|they)[ \t]+)?(?=(${NON_BASE_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_FORM.get(orig.toLowerCase())?.base ?? false)),
  rule({ id: 'aux-subject', category: 'Grammar', topic: 'Questions: do / does with the subject', concept: 'Questions and auxiliary verbs',
    confidence: 'certain', example: { wrong: 'Does I know him?', right: 'Do I know him?' },
    explanation: 'In questions, “does” goes with he, she, and it; “do” goes with I, you, we, and they.' },
    ctx => [
      ...targetHits(String.raw`(?:^|[.!?][ \t]+)(?=(Does)[ \t]+(?:I|you|we|they)${END})`, '', ctx, () => 'Do'),
      ...targetHits(String.raw`(?:^|[.!?][ \t]+)(?=(Do)[ \t]+(?:he|she|it)${END})`, '', ctx, () => 'Does'),
    ]),
  rule({ id: 'modal-form', category: 'Grammar', topic: 'Verb form after a modal', concept: 'Modal verbs',
    confidence: 'certain', example: { wrong: 'You should went now.', right: 'You should go now.' },
    explanation: (orig, sugg) => `A modal verb (can, could, will, would, should, must, may, might) is followed by the base form: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?:can|could|will|would|should|must|may|might|shall)[ \t]+(?=(${NON_BASE_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_FORM.get(orig.toLowerCase())?.base ?? false)),
  rule({ id: 'modal-to', category: 'Grammar', topic: 'Modal verb followed by “to”', concept: 'Modal verbs',
    confidence: 'certain', example: { wrong: 'I can to swim.', right: 'I can swim.' },
    explanation: 'Modal verbs are followed directly by the base verb. Remove “to”.' },
    ctx => targetHits(String.raw`\b(?:can|could|may|might|must|should|will|would|shall)(?=([ \t]+to)[ \t]+[a-z]+${END})`, 'i', ctx, drop)),
  rule({ id: 'have-pp', category: 'Grammar', topic: 'Past participle after have / has / had', concept: 'Present Perfect and Past Perfect',
    confidence: 'certain', example: { wrong: 'I have went there.', right: 'I have gone there.' },
    explanation: (orig, sugg) => `After have, has, or had, use the past participle: “${sugg ?? ''}”, not the simple past “${orig}”.` },
    ctx => targetHits(String.raw`(?:\b(?:have|has|had|having)|'ve)[ \t]+(?=(${alternation(HAS_DISTINCT_PAST.filter(v => v.pp !== v.past).map(v => v.past))})${END})`, 'i', ctx,
      orig => {
        const verb = VERB_BY_FORM.get(orig.toLowerCase());
        return verb && verb.pp !== verb.past ? verb.pp : false;
      })),
  rule({ id: 'to-base', category: 'Grammar', topic: 'Verb form after “to”', concept: 'Infinitives',
    confidence: 'likely', example: { wrong: 'I want to went home.', right: 'I want to go home.' },
    explanation: (orig, sugg) => `After “to”, use the base form of the verb: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\bto[ \t]+(?=(${PAST_NOT_AMBIGUOUS_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_FORM.get(orig.toLowerCase())?.base ?? false)),
  rule({ id: 'be-ing', category: 'Grammar', topic: 'Missing -ing after “be”', concept: 'Continuous tenses',
    confidence: 'likely', example: { wrong: 'She is go to school.', right: 'She is going to school.' },
    explanation: (orig, sugg) => `After a form of “be”, a continuous tense uses the -ing form: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?:am|is|are|was|were|be|been|being)[ \t]+(?=(${ING_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_BASE.get(orig.toLowerCase())?.ing ?? false)),
  rule({ id: 'tense-time-past', category: 'Grammar', topic: 'Tense: past time word with a present verb', concept: 'Past Simple',
    confidence: 'likely', example: { wrong: 'Yesterday I go to the park.', right: 'Yesterday I went to the park.' },
    explanation: (orig, sugg) => `“${orig}” appears with a finished past time (yesterday, last week, two days ago). Use the past form “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`(?:\b(?:yesterday|last (?:night|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|summer|winter|spring|autumn|fall)|\w+ (?:days?|weeks?|months?|years?) ago),?[ \t]+(?:I|you|he|she|it|we|they)[ \t]+)(?=(${DISTINCT_PAST_BASE_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_BASE.get(orig.toLowerCase())?.past ?? false)),
  rule({ id: 'tense-time-future', category: 'Grammar', topic: 'Tense: future time word with a past verb', concept: 'Future with will',
    confidence: 'likely', example: { wrong: 'Tomorrow I went to school.', right: 'Tomorrow I will go to school.' },
    explanation: (orig, sugg) => `“${orig}” refers to a future time. Use “will” with the base verb: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`(?:\b(?:tomorrow|next (?:week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|summer|winter|spring|autumn|fall)),?[ \t]+(?:I|you|he|she|it|we|they)[ \t]+)(?=(${PAST_ALT})${END})`, 'i', ctx,
      orig => {
        const verb = VERB_BY_FORM.get(orig.toLowerCase());
        return verb ? `will ${verb.base}` : false;
      })),
  rule({ id: 'tense-switch', category: 'Grammar', topic: 'Tense shift within a sentence', concept: 'Consistent tense',
    confidence: 'possible', example: { wrong: 'I went out and buy milk.', right: 'I went out and bought milk.' },
    explanation: (orig, sugg) => `The sentence starts in the past, so the verb after “and” or “but” may need the past form: “${sugg ?? ''}”. Keep it only if the shift is intentional.` },
    ctx => targetHits(String.raw`\b(?:I|he|she|we|they|you|it)[ \t]+(?:${PAST_ALT})${END}[^.!?\n]*?\b(?:and|but|then)[ \t]+(?:I|he|she|we|they|you)[ \t]+(?=(${DISTINCT_PAST_BASE_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_BASE.get(orig.toLowerCase())?.past ?? false)),
  rule({ id: 'double-negative', category: 'Grammar', topic: 'Double negative', concept: 'Negatives: one negative per clause',
    confidence: 'likely', example: { wrong: "I don't know nothing.", right: "I don't know anything." },
    explanation: (orig, sugg) => `In standard English, a negative verb is not combined with “${orig}”. Use “${sugg ?? ''}” instead.` },
    ctx => targetHits(String.raw`\b(?:don['’]t|do not|doesn['’]t|does not|didn['’]t|did not|can['’]t|cannot|won['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t)[ \t]+(?:\w+[ \t]+)?(?=(nothing|nobody|nowhere)${END})`, 'i', ctx,
      orig => ({ nothing: 'anything', nobody: 'anybody', nowhere: 'anywhere' } as Record<string, string>)[orig.toLowerCase()] ?? false)),

  // ----- Articles -----
  // Handled by the custom article scanner below.

  // ----- Prepositions and fixed phrases -----
  rule({ id: 'agree-am', category: 'Grammar', topic: 'Extra “am” before “agree”', concept: 'Verbs: agree',
    confidence: 'certain', example: { wrong: 'I am agree with you.', right: 'I agree with you.' },
    explanation: '“Agree” is a verb by itself. Remove “am”.' },
    ctx => targetHits(String.raw`\bI[ \t]+(?=(am )(?:agree|disagree)${END})`, 'i', ctx, drop)),
  rule({ id: 'irregular-past', category: 'Grammar', topic: 'Irregular past form', concept: 'Past Simple: irregular verbs',
    confidence: 'certain', example: { wrong: 'I seen him yesterday.', right: 'I saw him yesterday.' },
    explanation: (orig, sugg) => `“${orig}” is not used as a simple past form. Use “${sugg ?? ''}” with I, you, he, she, it, we, and they.` },
    ctx => [
      ...targetHits(String.raw`\b(?:I|you|he|she|it|we|they)[ \t]+(?=(seen)${END})`, 'i', ctx, to('saw')),
      ...targetHits(String.raw`\b(?:I|you|he|she|it|we|they)[ \t]+(?=(done)${END})`, 'i', ctx, to('did')),
    ]),
  rule({ id: 'irregular-plural', category: 'Grammar', topic: 'Irregular plural', concept: 'Plural nouns',
    confidence: 'certain', example: { wrong: 'Two childs are here.', right: 'Two children are here.' },
    explanation: (orig, sugg) => `“${orig}” has an irregular plural. Use “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?=(childs|mans|womans|foots|teeths|mouses|geeses)${END})`, 'i', ctx,
      orig => ({ childs: 'children', mans: 'men', womans: 'women', foots: 'feet', teeths: 'teeth', mouses: 'mice', geeses: 'geese' } as Record<string, string>)[orig.toLowerCase()] ?? false)),
  rule({ id: 'double-comparative', category: 'Grammar', topic: 'Double comparative', concept: 'Comparatives and superlatives',
    confidence: 'certain', example: { wrong: 'She is more smarter than me.', right: 'She is smarter than me.' },
    explanation: 'Use either “more” or the “-er” ending, not both. Remove “more”.' },
    ctx => targetHits(String.raw`\b(?=(more )(?:smarter|bigger|faster|older|younger|taller|stronger|easier|harder|larger|higher|lower|greater|cheaper|happier|richer|cleaner|prettier|busier|nicer|wiser|better|worse|best|worst)${END})`, 'i', ctx, drop)),
  rule({ id: 'uncountable-are', category: 'Grammar', topic: 'Singular verb with uncountable noun', concept: 'Uncountable nouns',
    confidence: 'likely', example: { wrong: 'The information are useful.', right: 'The information is useful.' },
    explanation: (orig, sugg) => `These nouns (information, advice, news, furniture, research, traffic) are uncountable and take a singular verb: “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?:information|advice|news|furniture|research|evidence|equipment|homework|luggage|traffic|software|knowledge)[ \t]+(?=(are|were)${END})`, 'i', ctx,
      orig => (orig.toLowerCase() === 'are' ? 'is' : 'was'))),
  rule({ id: 'number-of-are', category: 'Grammar', topic: 'Subject–verb agreement with “the number of”', concept: 'Subject–verb agreement',
    confidence: 'likely', example: { wrong: 'The number of students are high.', right: 'The number of students is high.' },
    explanation: (orig, sugg) => `“The number of …” takes a singular verb. Use “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\bthe number of [A-Za-z]+[ \t]+(?=(are|were)${END})`, 'i', ctx, orig => (orig.toLowerCase() === 'are' ? 'is' : 'was'))),
  rule({ id: 'each-of-verb', category: 'Grammar', topic: 'Subject–verb agreement after “each of”', concept: 'Subject–verb agreement',
    confidence: 'likely', example: { wrong: 'Each of the students have a book.', right: 'Each of the students has a book.' },
    explanation: 'After “each of”, “neither of”, “either of”, and “one of”, the verb is singular.' },
    ctx => targetHits(String.raw`\b(?:each|neither|either|one)[ \t]+of[ \t]+(?:(?:the|my|our|your|his|her|their|these|those)[ \t]+)?[A-Za-z]+[ \t]+(?=(have|are|were)${END})`, 'i', ctx,
      orig => ({ have: 'has', are: 'is', were: 'was' } as Record<string, string>)[orig.toLowerCase()] ?? false)),
  rule({ id: 'forward-to-ing', category: 'Grammar', topic: '“Look forward to” + -ing', concept: 'Gerunds and infinitives',
    confidence: 'likely', example: { wrong: 'I look forward to meet you.', right: 'I look forward to meeting you.' },
    explanation: '“To” here is a preposition, so it is followed by the -ing form.' },
    ctx => targetHits(String.raw`\bforward to[ \t]+(?=(${BASE_ALT})${END})`, 'i', ctx,
      orig => VERB_BY_BASE.get(orig.toLowerCase())?.ing ?? false)),
  rule({ id: 'what-relative', category: 'Grammar', topic: '“what” after a noun', concept: 'Relative clauses: that, which',
    confidence: 'likely', example: { wrong: 'This is the book what I read.', right: 'This is the book that I read.' },
    explanation: '“What” does not refer back to a noun. Use “that” or “which” after a noun.' },
    ctx => targetHits(String.raw`\b(?:the|a|an|this|that|my|your|his|her|our|their)[ \t]+(?:best|first|last|only|new|old|good|great|favourite|favorite)?[ \t]*(?:book|thing|film|movie|place|person|man|woman|friend|car|house|food|idea|story|song|game|city|day|year|book|bag|phone|dress)[ \t]+(?=(what)[ \t]+(?:I|we|you|they|he|she|it)${END})`, 'i', ctx, to('that'))),
  rule({ id: 'since-tense', category: 'Grammar', topic: 'Present perfect with “since” or “for”', concept: 'Present Perfect Continuous',
    confidence: 'possible', example: { wrong: 'I am living here since 2010.', right: 'I have been living here since 2010.' },
    explanation: 'With “since” or “for” and an action that started in the past and continues, the present perfect continuous is usually used (have been living). Check the meaning before changing it.' },
    ctx => targetHits(String.raw`\b(?:I|we|they|you|he|she|it)[ \t]+(?:am|is|are)[ \t]+(?=(\w+ing)${END}[^.!?\n]*?\bsince\b)`, 'i', ctx, () => null)),

  rule({ id: 'prep-discuss', category: 'Grammar', topic: 'Preposition after “discuss”', concept: 'Verbs with and without prepositions',
    confidence: 'certain', example: { wrong: 'We discussed about the plan.', right: 'We discussed the plan.' },
    explanation: '“Discuss” is followed directly by its object. Remove “about”.' },
    ctx => targetHits(String.raw`\bdiscuss(?:ed|es|ing)?(?=( about)${END})`, 'i', ctx, drop)),
  rule({ id: 'prep-arrive', category: 'Grammar', topic: 'Preposition after “arrive”', concept: 'Prepositions of place',
    confidence: 'likely', example: { wrong: 'We arrived to the station.', right: 'We arrived at the station.' },
    explanation: 'Use “arrive at” for a place such as a station, school, or building, and “arrive in” for a city or country. “Arrive to” is not used in standard English.' },
    ctx => targetHits(String.raw`\barriv(?:e|ed|es|ing)(?=( to)${END})`, 'i', ctx, exact(' at'))),
  rule({ id: 'prep-married', category: 'Grammar', topic: 'Preposition after “married”', concept: 'Adjective + preposition',
    confidence: 'certain', example: { wrong: 'She is married with him.', right: 'She is married to him.' },
    explanation: 'Use “married to” with a person.' },
    ctx => targetHits(String.raw`\bmarried(?=( with)${END})`, 'i', ctx, exact(' to'))),
  rule({ id: 'prep-depend', category: 'Grammar', topic: 'Preposition after “depend”', concept: 'Verbs with prepositions',
    confidence: 'certain', example: { wrong: 'It depends of the weather.', right: 'It depends on the weather.' },
    explanation: 'Use “depend on”, not “depend of”.' },
    ctx => targetHits(String.raw`\bdepend(?:s|ed|ing)?(?=( of)${END})`, 'i', ctx, exact(' on'))),
  rule({ id: 'prep-interested', category: 'Grammar', topic: 'Preposition after “interested”', concept: 'Adjective + preposition',
    confidence: 'certain', example: { wrong: 'I am interested on music.', right: 'I am interested in music.' },
    explanation: 'Use “interested in”.' },
    ctx => targetHits(String.raw`\binterested(?=( on)${END})`, 'i', ctx, exact(' in'))),
  rule({ id: 'prep-listen', category: 'Grammar', topic: 'Preposition after “listen”', concept: 'Verbs with prepositions',
    confidence: 'certain', example: { wrong: 'Please listen me.', right: 'Please listen to me.' },
    explanation: 'Use “listen to” before the person, music, or sound you hear.' },
    ctx => targetHits(String.raw`\b(?=(listen)[ \t]+(?:music|radio|songs?|the|him|her|them|me|us|your|my|our|their|his)${END})`, 'i', ctx, to('listen to'))),
  rule({ id: 'prep-explain', category: 'Grammar', topic: 'Preposition after “explain”', concept: 'Verbs with prepositions',
    confidence: 'certain', example: { wrong: 'Can you explain me the rule?', right: 'Can you explain the rule to me?' },
    explanation: 'Use “explain to” before the person who receives the explanation.' },
    ctx => targetHits(String.raw`\b(?=(explain(?:ed|s|ing)?)[ \t]+(?:me|us|him|her|them)${END})`, 'i', ctx, orig => keepCase(orig, `${orig} to`))),
  rule({ id: 'prep-consist', category: 'Grammar', topic: 'Preposition after “consist”', concept: 'Verbs with prepositions',
    confidence: 'certain', example: { wrong: 'The team consists from five people.', right: 'The team consists of five people.' },
    explanation: 'Use “consist of”.' },
    ctx => targetHits(String.raw`\bconsist(?:s|ed|ing)?(?=( from)${END})`, 'i', ctx, exact(' of'))),
  rule({ id: 'prep-emphasise', category: 'Grammar', topic: 'Preposition after “emphasise”', concept: 'Verbs with prepositions',
    confidence: 'certain', example: { wrong: 'She emphasised on safety.', right: 'She emphasised safety.' },
    explanation: '“Emphasise” is followed directly by its object. Remove “on”.' },
    ctx => targetHits(String.raw`\bemphasi[sz]e(?:s|d|ing)?(?=( on)${END})`, 'i', ctx, drop)),
  rule({ id: 'prep-resemble', category: 'Grammar', topic: 'Preposition after “resemble” and “marry”', concept: 'Verbs with and without prepositions',
    confidence: 'certain', example: { wrong: 'He resembles with his father.', right: 'He resembles his father.' },
    explanation: '“Resemble”, “marry”, and “enter” take their object directly, without “with” or “in”.' },
    ctx => targetHits(String.raw`\b(?:resembles?|resembled|resembling|marry|marries|married|marrying)(?=( with)${END})`, 'i', ctx, drop)),
  rule({ id: 'prep-enter', category: 'Grammar', topic: 'Preposition after “enter”', concept: 'Verbs with and without prepositions',
    confidence: 'likely', example: { wrong: 'She entered in the room.', right: 'She entered the room.' },
    explanation: '“Enter” is followed directly by the place. Remove “in”.' },
    ctx => targetHits(String.raw`\bent(?:er|ers|ered|ering)(?=( in)[ \t]+(?:the|a|an|this|that|my|your|his|her|our|their)${END})`, 'i', ctx, drop)),
  rule({ id: 'prep-good-at', category: 'Grammar', topic: 'Preposition after “good”', concept: 'Adjective + preposition',
    confidence: 'likely', example: { wrong: 'I am good in English.', right: 'I am good at English.' },
    explanation: 'For skills, use “good at”.' },
    ctx => targetHits(String.raw`\bgood(?=( in)[ \t]+(?:English|maths?|science|sports?|writing|speaking|reading|music|cooking|drawing|languages?)${END})`, 'i', ctx, exact(' at'))),
  rule({ id: 'prep-different', category: 'Grammar', topic: 'Preposition after “different”', concept: 'Adjective + preposition',
    confidence: 'likely', example: { wrong: 'This is different than that.', right: 'This is different from that.' },
    explanation: '“Different from” is the standard form. “Different than” is common in US English, so check your audience.' },
    ctx => targetHits(String.raw`\bdifferent(?=( than)${END})`, 'i', ctx, exact(' from'))),
  rule({ id: 'prep-weekend', category: 'Grammar', topic: 'Preposition with “weekend”', concept: 'Prepositions of time',
    confidence: 'likely', example: { wrong: 'I am busy in the weekend.', right: 'I am busy on the weekend.' },
    explanation: 'Use “on the weekend” (US) or “at the weekend” (UK).' },
    ctx => targetHits(String.raw`\b(?=(in)[ \t]+the weekend${END})`, 'i', ctx, to('on'))),
  rule({ id: 'prep-attention', category: 'Grammar', topic: 'Preposition after “pay attention”', concept: 'Fixed phrases',
    confidence: 'likely', example: { wrong: 'Pay attention at the teacher.', right: 'Pay attention to the teacher.' },
    explanation: 'Use “pay attention to”.' },
    ctx => targetHits(String.raw`\bpay attention(?=( at)${END})`, 'i', ctx, exact(' to'))),
  rule({ id: 'phrase-reason', category: 'Grammar', topic: '“The reason is because”', concept: 'Clauses after “the reason is”',
    confidence: 'likely', example: { wrong: 'The reason is because I was tired.', right: 'The reason is that I was tired.' },
    explanation: 'In formal writing, use “the reason is that”. “The reason is because” repeats the idea.' },
    ctx => targetHits(String.raw`\breason is(?=( because)${END})`, 'i', ctx, exact(' that'))),

  // ----- Pronouns -----
  rule({ id: 'pron-between', category: 'Grammar', topic: 'Object pronoun after a preposition', concept: 'Pronouns: subject and object forms',
    confidence: 'certain', example: { wrong: 'Between you and I, it is a secret.', right: 'Between you and me, it is a secret.' },
    explanation: 'After a preposition such as “between”, use the object form “me”, not “I”.' },
    ctx => targetHits(String.raw`\bbetween (?:you|him|her|them|us|me) and (?=(I)${END})`, 'i', ctx, exact('me'))),
  rule({ id: 'pron-me-and', category: 'Grammar', topic: 'Subject pronoun in a compound subject', concept: 'Pronouns: subject and object forms',
    confidence: 'likely', example: { wrong: 'Me and my friend went home.', right: 'My friend and I went home.' },
    explanation: 'When two people are the subject of a sentence, use the subject pronoun “I”, and put the other person first.' },
    ctx => targetHits(String.raw`(?:^|[.!?][ \t]+)(?=(Me and (?:my [a-z]+|[A-Z][a-z]+))${END})`, '', ctx, orig => {
      const mine = /^Me and my ([a-z]+)$/.exec(orig);
      if (mine) return `My ${mine[1]} and I`;
      const name = /^Me and ([A-Z][a-z]+)$/.exec(orig);
      return name ? `${name[1]} and I` : null;
    })),
  rule({ id: 'pron-its', category: 'Grammar', topic: 'its / it’s', concept: 'Possessive pronouns and contractions',
    confidence: 'likely', example: { wrong: "Its a good day.", right: "It's a good day." },
    explanation: '“It’s” means “it is” or “it has”. “Its” shows possession, as in “its colour”.' },
    ctx => targetHits(String.raw`\b(?=(its)[ \t]+(?:a|an|the|not|very|going|time|been|true|important|raining|possible|easy|hard|too|really|always|just|still|almost|about|one)${END})`, 'i', ctx, orig => keepCase(orig, "it's"))),
  rule({ id: 'pron-your', category: 'Grammar', topic: 'your / you’re', concept: 'Possessive pronouns and contractions',
    confidence: 'likely', example: { wrong: "Your going to love it.", right: "You're going to love it." },
    explanation: '“You’re” means “you are”. “Your” shows possession, as in “your book”.' },
    ctx => targetHits(String.raw`\b(?=(your)[ \t]+(?:going|a|an|the|not|so|very|sure|welcome|always|really|doing|coming|being|able|ready|happy)${END})`, 'i', ctx, orig => keepCase(orig, "you're"))),
  rule({ id: 'pron-their', category: 'Grammar', topic: 'their / there', concept: 'Possessive pronouns and existence',
    confidence: 'certain', example: { wrong: 'Their is a problem.', right: 'There is a problem.' },
    explanation: '“There” introduces something that exists, as in “there is” or “there are”. “Their” shows possession.' },
    ctx => targetHits(String.raw`\b(?=(their)[ \t]+(?:is|are|was|were|will|has|have|isn't|aren't|must|might)${END})`, 'i', ctx, orig => keepCase(orig, 'there'))),
  rule({ id: 'pron-there-noun', category: 'Grammar', topic: 'there / their before a noun', concept: 'Possessive pronouns',
    confidence: 'likely', example: { wrong: 'There books are on the table.', right: 'Their books are on the table.' },
    explanation: '“Their” shows that people own something. “There” points to a place or existence.' },
    ctx => targetHits(String.raw`\b(?=(there)[ \t]+(?:books|friends|parents|children|homes|houses|cars|own|family|families|money|house|car|bags|phones|ideas|rooms|jobs|team|teams)${END})`, 'i', ctx, orig => keepCase(orig, 'their'))),
  rule({ id: 'pron-you-was', category: 'Grammar', topic: 'Subject–verb agreement in past tense', concept: 'Past Simple of “to be”',
    confidence: 'certain', example: { wrong: 'We was late.', right: 'We were late.' },
    explanation: 'Use “were” with you, we, and they in the past.' },
    ctx => targetHits(String.raw`\b(?:we|they|you)[ \t]+(?=(was)${END})`, 'i', ctx, to('were'))),

  // ----- Word choice and commonly confused words -----
  rule({ id: 'wc-then-than', category: 'Word choice', topic: 'then / than', concept: 'Comparatives',
    confidence: 'certain', example: { wrong: 'She is taller then me.', right: 'She is taller than me.' },
    explanation: 'Use “than” to compare two things. “Then” means “at that time” or “next”.' },
    ctx => targetHits(String.raw`\b(?:more|less|better|worse|bigger|smaller|older|younger|faster|slower|higher|lower|taller|greater|rather|other|easier|harder|cheaper|later|earlier)[ \t]+(?=(then)${END})`, 'i', ctx, to('than'))),
  rule({ id: 'wc-effect', category: 'Word choice', topic: 'affect / effect', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: 'The affect of rain was clear.', right: 'The effect of rain was clear.' },
    explanation: '“Effect” is usually a noun (“the effect of”). “Affect” is usually a verb (“to affect”).' },
    ctx => targetHits(String.raw`\b(?:the|an?|this|that|its|no|any|some|positive|negative|side|major|minor|big|great|strong|lasting|general|overall)[ \t]+(?=(affect)[ \t]+(?:of|on|upon|for)${END})`, 'i', ctx, to('effect'))),
  rule({ id: 'wc-lose', category: 'Word choice', topic: 'lose / loose', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: 'Do not loose your ticket.', right: 'Do not lose your ticket.' },
    explanation: '“Lose” (to misplace or fail to win) is a verb. “Loose” means “not tight”.' },
    ctx => targetHits(String.raw`\b(?:to|will|won['’]t|wouldn['’]t|don['’]t|didn['’]t|can['’]t|could|might|may|must|should|not|never)[ \t]+(?=(loose)${END})`, 'i', ctx, to('lose'))),
  rule({ id: 'wc-whose', category: 'Word choice', topic: 'who’s / whose', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: "Who's bag is this?", right: "Whose bag is this?" },
    explanation: '“Whose” asks about possession. “Who’s” means “who is” or “who has”.' },
    ctx => targetHits(String.raw`(?=(who['’]s)[ \t]+(?:book|car|house|idea|turn|phone|bag|job|fault|decision|pen|coat|family|opinion|choice|name)${END})`, 'i', ctx, orig => keepCase(orig, 'whose'))),
  rule({ id: 'wc-could-of', category: 'Word choice', topic: 'could of / would of', concept: 'Modal + have',
    confidence: 'certain', example: { wrong: 'I could of helped.', right: 'I could have helped.' },
    explanation: 'After a modal (could, would, should, might, must), use “have”. “Of” is a misspelling of “’ve”.' },
    ctx => targetHits(String.raw`\b(?:could|would|should|might|must)[ \t]+(?=(of)${END})`, 'i', ctx, to('have'))),
  rule({ id: 'wc-advice', category: 'Word choice', topic: 'advice / advise', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: 'I advice you to rest.', right: 'I advise you to rest.' },
    explanation: '“Advise” is the verb. “Advice” is the noun.' },
    ctx => targetHits(String.raw`\b(?=(advice)[ \t]+(?:you|him|her|them|us|me)${END})`, 'i', ctx, to('advise'))),
  rule({ id: 'wc-except', category: 'Word choice', topic: 'accept / except', concept: 'Commonly confused words',
    confidence: 'certain', example: { wrong: 'Everyone accept Sam came.', right: 'Everyone except Sam came.' },
    explanation: '“Except” means “but not”. “Accept” means “to receive” or “agree to”.' },
    ctx => targetHits(String.raw`\b(?:everyone|everybody|nobody|nothing|anyone|anybody|anything|everything)[ \t]+(?=(accept)${END})`, 'i', ctx, to('except'))),
  rule({ id: 'wc-whether', category: 'Word choice', topic: 'whether / weather', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: "I don't know weather he will come.", right: "I don't know whether he will come." },
    explanation: '“Whether” introduces a choice or uncertainty. “Weather” is the climate.' },
    ctx => targetHits(String.raw`\b(?:know|knew|ask|asked|wonder|wondered|decide|decided|doubt|sure|tell|told)[ \t]+(?=(weather)${END})`, 'i', ctx, to('whether'))),
  rule({ id: 'wc-insure', category: 'Word choice', topic: 'ensure / insure', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: 'Please insure that the door is locked.', right: 'Please ensure that the door is locked.' },
    explanation: '“Ensure” means “make sure”. “Insure” is about insurance.' },
    ctx => targetHits(String.raw`\b(?=(insure)[ \t]+that${END})`, 'i', ctx, to('ensure'))),
  rule({ id: 'wc-less-fewer', category: 'Word choice', topic: 'less / fewer', concept: 'Countable and uncountable nouns',
    confidence: 'likely', example: { wrong: 'There were less people there.', right: 'There were fewer people there.' },
    explanation: 'Use “fewer” with countable plural nouns (people, cars). Use “less” with uncountable nouns (water, time).' },
    ctx => targetHits(String.raw`\b(?=(less)[ \t]+(?:people|students|mistakes|cars|books|friends|days|hours|things|problems|items|questions|errors|apples|cookies|calories|employees|members|children|papers|pages|cups)${END})`, 'i', ctx, to('fewer'))),
  rule({ id: 'wc-irregardless', category: 'Word choice', topic: 'Non-standard word', concept: 'Standard vocabulary',
    confidence: 'certain', example: { wrong: 'Irregardless of the rain, we went.', right: 'Regardless of the rain, we went.' },
    explanation: '“Irregardless” is non-standard. Use “regardless”.' },
    ctx => targetHits(String.raw`\b(?=(irregardless)${END})`, 'i', ctx, to('regardless'))),
  rule({ id: 'wc-intents', category: 'Word choice', topic: 'Fixed phrase', concept: 'Idioms',
    confidence: 'certain', example: { wrong: 'For all intensive purposes, we are done.', right: 'For all intents and purposes, we are done.' },
    explanation: 'The standard idiom is “for all intents and purposes”.' },
    ctx => targetHits(String.raw`\b(?=(for all intensive purposes)${END})`, 'i', ctx, exact('for all intents and purposes'))),
  rule({ id: 'wc-despite', category: 'Word choice', topic: '“Despite of”', concept: 'Prepositions and conjunctions',
    confidence: 'certain', example: { wrong: 'Despite of the rain, we went.', right: 'Despite the rain, we went.' },
    explanation: '“Despite” is never followed by “of”.' },
    ctx => targetHits(String.raw`\b(?=(despite of)${END})`, 'i', ctx, to('despite'))),
  rule({ id: 'wc-very-unique', category: 'Word choice', topic: '“Very unique”', concept: 'Adjectives',
    confidence: 'possible', example: { wrong: 'This is a very unique design.', right: 'This is a unique design.' },
    explanation: '“Unique” means “one of a kind”, so it is usually not made stronger with “very”. Keep it if you mean something else.' },
    ctx => targetHits(String.raw`\b(?=(very )unique${END})`, 'i', ctx, drop)),
  rule({ id: 'wc-alot', category: 'Word choice', topic: 'alot', concept: 'Spelling and word form',
    confidence: 'certain', example: { wrong: 'I like it alot.', right: 'I like it a lot.' },
    explanation: '“A lot” is two words.' },
    ctx => matchHits(String.raw`\balot\b`, 'i', ctx, to('a lot'))),

  // ----- Conjunctions -----
  rule({ id: 'conj-although-but', category: 'Sentence structure', topic: 'Double contrast: although … but', concept: 'Conjunctions',
    confidence: 'likely', example: { wrong: 'Although it was late but we stayed.', right: 'Although it was late, we stayed.' },
    explanation: '“Although” already introduces a contrast, so “but” is not needed in the same clause. Use a comma instead.' },
    ctx => targetHits(String.raw`(?:^|[.!?\n][ \t]*)(?:although|though|even though)\b[^,.;!?\n]*?(?=( but)${END})`, 'i', ctx, exact(','))),

  // ----- Sentence structure -----
  rule({ id: 'comma-intro', category: 'Punctuation', topic: 'Comma after an introductory word', concept: 'Punctuation: commas',
    confidence: 'likely', example: { wrong: 'However I was tired.', right: 'However, I was tired.' },
    explanation: 'Introductory words such as “however”, “finally”, and “for example” are usually followed by a comma.' },
    ctx => introCommaHits(ctx)),
  rule({ id: 'sentence-fragment-subordinate', category: 'Sentence structure', topic: 'Possible sentence fragment', concept: 'Complete sentences',
    confidence: 'possible', example: { wrong: 'Because I was tired.', right: 'Because I was tired, I went to bed.' },
    explanation: 'This short sentence starts with a subordinating word (because, although, when, if), so it may be missing a main clause. Check whether it is complete.' },
    ctx => fragmentHits(ctx)),

  // ----- Punctuation -----
  rule({ id: 'punct-repeated', category: 'Punctuation', topic: 'Repeated punctuation', concept: 'Punctuation: marks',
    confidence: 'certain', example: { wrong: 'What!!', right: 'What!' },
    explanation: 'Use one punctuation mark in formal writing. Ellipsis is written as three dots.' },
    ctx => matchHits(String.raw`!{2,}|\?{2,}|,{2,}|\.{4,}`, '', ctx, orig => (orig.startsWith('..') ? '...' : orig.charAt(0)))),
  rule({ id: 'punct-sequence', category: 'Punctuation', topic: 'Two punctuation marks together', concept: 'Punctuation: marks',
    confidence: 'likely', example: { wrong: 'Is it ready,?', right: 'Is it ready?' },
    explanation: 'A comma, semicolon, or colon is not normally followed directly by a sentence-ending mark. Keep one.' },
    ctx => targetHits(String.raw`(?=([,;:][.!?])(?![.!?]))`, '', ctx, orig => orig.charAt(1))),
  rule({ id: 'punct-space-before', category: 'Punctuation', topic: 'Space before punctuation', concept: 'Punctuation: spacing',
    confidence: 'certain', example: { wrong: 'I like tea , coffee.', right: 'I like tea, coffee.' },
    explanation: 'Do not put a space before a comma, semicolon, colon, question mark, or exclamation mark.' },
    ctx => targetHits(String.raw`\S(?=( +)[,;:!?](?![)\]]))`, '', ctx, drop)),
  rule({ id: 'punct-space-after-comma', category: 'Punctuation', topic: 'Missing space after punctuation', concept: 'Punctuation: spacing',
    confidence: 'likely', example: { wrong: 'First,we ate.', right: 'First, we ate.' },
    explanation: 'Put one space after a comma, semicolon, colon, question mark, or exclamation mark.' },
    ctx => matchHits(String.raw`[,;:!?][A-Za-z]`, '', ctx, (orig, m, start, c) => {
      if (orig.charAt(0) === ':' && /\b(?:https?|ftp)$/i.test(c.text.slice(0, start))) return false;
      return `${orig.charAt(0)} ${orig.charAt(1)}`;
    })),
  rule({ id: 'punct-space-after-period', category: 'Punctuation', topic: 'Missing space after a full stop', concept: 'Punctuation: spacing',
    confidence: 'likely', example: { wrong: 'It was late.We left.', right: 'It was late. We left.' },
    explanation: 'Put a space after a full stop before the next sentence.' },
    ctx => matchHits(String.raw`\b[A-Za-z]{2,}\.[A-Z][a-z]`, '', ctx, orig => orig.replace('.', '. '))),
  rule({ id: 'punct-symbols', category: 'Punctuation', topic: 'Unusual symbol sequence', concept: 'Punctuation: marks',
    confidence: 'possible', example: null,
    explanation: 'Check whether repeated symbols are intentional. Formal writing usually avoids decorative or accidental symbols.' },
    ctx => matchHits(String.raw`[<>]{2,}|[#$%^&*]{3,}`, '', ctx, () => null)),
  rule({ id: 'punct-brackets', category: 'Punctuation', topic: 'Unmatched bracket', concept: 'Punctuation: brackets',
    confidence: 'likely', example: null,
    explanation: 'This bracket has no matching partner. Check that each opening bracket has a closing one.' },
    ctx => bracketHits(ctx)),
  rule({ id: 'punct-end', category: 'Punctuation', topic: 'Missing end punctuation', concept: 'Punctuation: full stop, question mark, exclamation mark',
    confidence: 'possible', example: { wrong: 'I went to the park', right: 'I went to the park.' },
    explanation: 'This line of at least three words has no end punctuation. Add a full stop, question mark, or exclamation mark if it is a sentence.' },
    ctx => endPunctuationHits(ctx)),

  // ----- Capitalisation -----
  rule({ id: 'cap-sentence', category: 'Capitalisation', topic: 'Capital letter at the start of a sentence', concept: 'Capital letters',
    confidence: 'certain', example: { wrong: 'it was late. we left.', right: 'It was late. We left.' },
    explanation: 'Begin each sentence with a capital letter.' },
    ctx => capitalStartHits(ctx)),
  rule({ id: 'cap-i', category: 'Capitalisation', topic: 'Capital I', concept: 'Capital letters',
    confidence: 'certain', example: { wrong: 'Yesterday i went home.', right: 'Yesterday I went home.' },
    explanation: 'The pronoun “I” is always a capital letter, even in the middle of a sentence.' },
    ctx => capitalIHits(ctx)),

  // ----- Repetition and spelling -----
  rule({ id: 'repeat-word', category: 'Grammar', topic: 'Repeated word', concept: 'Editing for accidental repetition',
    confidence: 'certain', example: { wrong: 'I went to the the park.', right: 'I went to the park.' },
    explanation: 'The same word appears twice in a row. Remove the accidental repetition unless it is intentional.' },
    ctx => repeatedWordHits(ctx)),
  rule({ id: 'spacing-extra', category: 'Punctuation', topic: 'Extra spaces', concept: 'Punctuation: spacing',
    confidence: 'certain', example: { wrong: 'I  like  tea.', right: 'I like tea.' },
    explanation: 'Use a single space between words.' },
    ctx => targetHits(String.raw`\S(?=( {2,})\S)`, '', ctx, exact(' '))),
  rule({ id: 'spelling-common', category: 'Spelling', topic: 'Common spelling mistake', concept: 'Spelling',
    confidence: 'certain', example: { wrong: 'I recieve the letter.', right: 'I receive the letter.' },
    explanation: 'This word is commonly misspelled. Check the spelling in a dictionary.' },
    ctx => matchHits(String.raw`\b(?:${alternation(Object.keys(SPELLING))})\b`, 'i', ctx,
      orig => keepCase(orig, SPELLING[orig.toLowerCase()] ?? orig))),

  // ----- Articles, pronoun, and verb-sentence checks -----
  rule({ id: 'article-verb', category: 'Grammar', topic: 'Article before a verb', concept: 'Articles: a, an, the',
    confidence: 'possible', example: { wrong: 'The is my book.', right: 'The answer is my book.' },
    explanation: 'An article is normally followed by a noun, not a verb. Check whether a noun is missing.' },
    ctx => targetHits(String.raw`\b(?:a|an|the)[ \t]+(?=(is|are|was|were)${END})`, '', ctx, () => null)),
  // --- Added in the advanced writing pass. Each pattern is narrow on purpose. ---
  rule({ id: 'irregular-overregular', category: 'Grammar', topic: 'Irregular past form', concept: 'Past Simple: irregular verbs',
    confidence: 'certain', example: { wrong: 'She gived me a gift.', right: 'She gave me a gift.' },
    explanation: (orig, sugg) => `“${orig}” is not a standard past form. Use “${sugg ?? ''}”.` },
    ctx => targetHits(String.raw`\b(?:I|you|he|she|it|we|they)[ \t]+(?=(${alternation(Object.keys(OVERREGULAR))})${END})`, 'i', ctx,
      orig => keepCase(orig, OVERREGULAR[orig.toLowerCase()] ?? orig))),
  rule({ id: 'since-duration', category: 'Grammar', topic: 'since or for with a period of time', concept: 'Present Perfect: since and for',
    confidence: 'likely', example: { wrong: 'I have lived here since two years.', right: 'I have lived here for two years.' },
    explanation: 'Use “since” with a point in time (since 2015, since Monday). Use “for” with a period of time (for two years, for a week).' },
    ctx => targetHits(String.raw`\b(?=(since)[ \t]+(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|several|many|few|\d+)[ \t]+(?:years?|months?|weeks?|days?|hours?|minutes?)${END}(?![ \t]+ago))`, 'i', ctx, to('for'))),
  rule({ id: 'hardly-negative', category: 'Grammar', topic: 'Double negative with “hardly”', concept: 'Negatives: one negative per clause',
    confidence: 'likely', example: { wrong: 'I can’t hardly wait.', right: 'I can hardly wait.' },
    explanation: '“Hardly”, “scarcely”, and “barely” already mean “almost not”, so they are not used together with “not” or “n’t”. Remove the negative: “can hardly”.' },
    ctx => targetHits(String.raw`\b(?=(can['’]t|cannot|couldn['’]t|could not)[ \t]+(?:hardly|scarcely|barely)${END})`, 'i', ctx,
      orig => (/^couldn|^could/i.test(orig) ? 'could' : 'can'))),
  rule({ id: 'its-possessive-noun', category: 'Grammar', topic: 'its / it’s', concept: 'Possessive pronouns and contractions',
    confidence: 'likely', example: { wrong: 'The dog wagged it’s tail.', right: 'The dog wagged its tail.' },
    explanation: '“It’s” means “it is” or “it has”. Before a noun that belongs to something, use “its” with no apostrophe: “its tail”, “its colour”.' },
    ctx => targetHits(String.raw`\b(?=(it['’]s)[ \t]+(?:tails?|colou?rs?|names?|own|heads?|bod(?:y|ies)|wings?|leaves|fur|owners?|surface|purpose|shape|values?|parts?)${END})`, 'i', ctx, orig => keepCase(orig, 'its'))),
  rule({ id: 'youre-possessive-noun', category: 'Grammar', topic: 'your / you’re', concept: 'Possessive pronouns and contractions',
    confidence: 'likely', example: { wrong: 'I need you’re help.', right: 'I need your help.' },
    explanation: '“You’re” means “you are”. Before a noun, use “your” with no apostrophe: “your help”, “your book”.' },
    ctx => targetHits(String.raw`\b(?=(you['’]re)[ \t]+(?:help|idea|ideas|book|books|names?|friends?|time|opinion|work|car|house|phone|family|team|choice|turn|bag|answers?|questions?|password|money|advice|permission|plans?|emails?|essays?)${END})`, 'i', ctx, orig => keepCase(orig, 'your'))),
  rule({ id: 'punct-space-before-period', category: 'Punctuation', topic: 'Space before a full stop', concept: 'Punctuation: spacing',
    confidence: 'likely', example: { wrong: 'He said hello . Then he left.', right: 'He said hello. Then he left.' },
    explanation: 'Do not put a space before a full stop. Put one space after it, before the next sentence.' },
    ctx => targetHits(String.raw`\S(?=( +)\.(?=\s|$))`, '', ctx, drop)),
  rule({ id: 'past-time-progressive', category: 'Grammar', topic: 'Finished time word with a present form', concept: 'Past Continuous',
    confidence: 'likely', example: { wrong: 'Last year I am studying hard.', right: 'Last year I was studying hard.' },
    explanation: 'Words such as “yesterday”, “last year”, and “two days ago” point to a finished time in the past, so use was or were with -ing: “I was studying”.' },
    ctx => targetHits(String.raw`\b(?:yesterday|last (?:night|week|month|year|summer|winter|spring|autumn|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:one|two|three|four|five|\d+) (?:days|weeks|months|years|hours) ago),?[ \t]+(?:(?:I|he|she|it|we|they|you)[ \t]+)?(?=(am|is|are)[ \t]+\w+ing${END})`, 'i', ctx,
      orig => (orig.toLowerCase() === 'are' ? 'were' : 'was'))),
  // --- Optional style suggestions. Possible confidence, never required. ---
  rule({ id: 'style-wordy', category: 'Style', kind: 'style', topic: 'Wordy phrase', concept: 'Conciseness',
    confidence: 'possible', example: { wrong: 'We left in order to catch the bus.', right: 'We left to catch the bus.' },
    explanation: (orig, sugg) => `Optional: “${orig.toLowerCase()}” can often be shortened to “${sugg ?? ''}” without changing the meaning.` },
    ctx => matchHits(String.raw`\b(?:${alternation(Object.keys(WORDY))})\b`, 'i', ctx,
      orig => keepCase(orig, WORDY[orig.toLowerCase()] ?? orig))),
  rule({ id: 'double-form-short-adjective', category: 'Grammar', topic: 'Double comparative (short adjective)', concept: 'Comparatives and superlatives',
    confidence: 'likely', example: { wrong: 'It is more happy than before.', right: 'It is happier than before.' },
    explanation: (orig, sugg) => `“${orig}” combines “${orig.split(/\s+/)[0]}” with a short adjective. Use “${sugg ?? ''}” instead. Short adjectives take the -er or -est ending, not “more” or “most”.` },
    ctx => matchHits(String.raw`\b(?:more|most)[ \t]+(?:${alternation(Object.keys(SHORT_ADJ))})${END}`, 'i', ctx,
      orig => keepCase(orig, shortAdjectiveForm(orig)))),
  rule({ id: 'not-except-accept', category: 'Word choice', topic: 'accept / except', concept: 'Commonly confused words',
    confidence: 'likely', example: { wrong: 'I will not except the conditions.', right: 'I will not accept the conditions.' },
    explanation: '“Except” means “but not” (for example, “everyone except Sam”). After “not”, to agree to or receive something, use “accept”. Check the meaning if you mean to exclude someone from a rule.' },
    ctx => targetHits(String.raw`(?:\bnot|\bnever|n['’]t)[ \t]+(?=(except)[ \t]+(?:the|a|an|this|that|these|those|my|your|his|her|their|our|its|any|some|every|all)${END})`, 'i', ctx, to('accept'))),
];

// ---------------------------------------------------------------------------
// Custom scanners (rules that need more than one regex)
// ---------------------------------------------------------------------------

function verbFormHint(orig: string, kind: 's'): string {
  const verb = VERB_BY_BASE.get(orig.toLowerCase());
  return verb ? verb[kind] : orig;
}

function introCommaHits(ctx: Ctx): Hit[] {
  const intro = String.raw`However|Therefore|Moreover|Furthermore|Additionally|Consequently|Unfortunately|Fortunately|Finally|Meanwhile|Overall|Similarly|In fact|In addition|For example|For instance|Nevertheless|Nonetheless|Luckily|Sadly|Honestly`;
  const hits: Hit[] = [];
  for (const m of run(String.raw`(^[ \t]*|[.!?][ \t]+|\n[ \t]*)(${intro})(?=[ \t]+[A-Za-z])`, '', ctx.masked)) {
    const word = m[2];
    const nextWord = (ctx.masked.slice(m.index + m[0].length).trimStart().split(/\s+/)[0] ?? '').toLowerCase();
    if (word === 'However' && /^(much|many|hard|far|long|often|small|big|great|good|bad|fast|slow|early|late|quickly|good|soon)$/.test(nextWord)) continue;
    const start = m.index + m[1].length;
    hits.push({ start, end: start + word.length, suggestion: `${word},` });
  }
  return hits;
}

function fragmentHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(String.raw`[^.!?\n]+`, '', ctx.masked)) {
    const segment = m[0];
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const start = m.index + (segment.length - segment.trimStart().length);
    const end = start + trimmed.length;
    const words = trimmed.split(/\s+/);
    const first = (words[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
    // A lone word counts as a fragment only when it is closed by sentence punctuation (not a name or sign-off line).
    const closedBySentence = /[.!?]/.test(ctx.text.charAt(m.index + segment.length));
    if (words.length === 1 && closedBySentence && /^[A-Za-z][A-Za-z'’-]*$/.test(trimmed) && !INTERJECTIONS.has(trimmed.toLowerCase())) {
      hits.push({ start, end, suggestion: null });
    } else if (words.length <= 4 && SUBORDINATORS.has(first) && !segment.includes(',')) {
      hits.push({ start, end, suggestion: null });
    }
  }
  return hits;
}

function bracketHits(ctx: Ctx): Hit[] {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: number[] = [];
  const hits: Hit[] = [];
  for (let i = 0; i < ctx.masked.length; i += 1) {
    const ch = ctx.masked.charAt(i);
    if (ch === '(' || ch === '[' || ch === '{') stack.push(i);
    else if (ch in pairs) {
      const top = stack[stack.length - 1];
      if (top !== undefined && ctx.masked.charAt(top) === pairs[ch]) stack.pop();
      else hits.push({ start: i, end: i + 1, suggestion: null });
    }
  }
  for (const index of stack) hits.push({ start: index, end: index + 1, suggestion: null });
  return hits;
}

function endPunctuationHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  let offset = 0;
  for (const line of ctx.masked.split('\n')) {
    const body = line.replace(/\s+$/, '');
    const words = body.trim().split(/\s+/).filter(Boolean);
    const last = /[A-Za-z0-9’']+$/.exec(body);
    if (words.length >= 3 && /[A-Za-z0-9]$/.test(body) && last) {
      const start = offset + last.index;
      hits.push({ start, end: start + last[0].length, suggestion: `${ctx.text.slice(start, start + last[0].length)}.` });
    }
    offset += line.length + 1;
  }
  return hits;
}

const ABBREVIATION_END = /\b(?:e\.g|i\.e|etc|vs|approx|Mr|Mrs|Ms|Dr|St|Jr|Sr|fig|vol|pp|no|dept|est|inc|ltd|co)\.$/i;

function capitalStartHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(String.raw`(^[ \t]*|[.!?][ \t\r\n]+|\n[ \t]*)([a-z])`, '', ctx.masked)) {
    if (m[1].charAt(0) === '.' && ABBREVIATION_END.test(ctx.text.slice(0, m.index + 1))) continue;
    if (m[1].charAt(0) === '.' && (ctx.text.charAt(m.index - 1) === '.' || ctx.text.charAt(m.index + 1) === '.')) continue;
    const start = m.index + m[0].length - 1;
    hits.push({ start, end: start + 1, suggestion: m[2].toUpperCase() });
  }
  return hits;
}

function capitalIHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(String.raw`(^|[^\w.'’\-])(i)(?![\w.\-])`, '', ctx.masked)) {
    const start = m.index + m[1].length;
    hits.push({ start, end: start + 1, suggestion: 'I' });
  }
  return hits;
}

const REPEAT_PAIR = String.raw`\b([A-Za-z]+)([ \t]+)\1\b`;

function repeatedWordHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(REPEAT_PAIR, 'i', ctx.masked)) {
    if (REPEAT_OK.has(m[1].toLowerCase())) continue;
    const start = m.index + m[1].length;
    hits.push({ start, end: m.index + m[0].length, suggestion: '' });
  }
  return hits;
}

/** Article hits: “a” before a vowel sound, or “an” before a consonant sound. */
function articleHits(ctx: Ctx): Hit[] {
  const hits: Hit[] = [];
  for (const m of run(String.raw`\b(an?|An?)[ \t]+([A-Za-z][A-Za-z'’-]*)`, '', ctx.masked)) {
    const article = m[1];
    const word = m[2];
    const lower = word.toLowerCase();
    if (word.length >= 2 && word === word.toUpperCase()) continue;
    if (ARTICLE_NEXT_FUNCTION.has(lower) || ARTICLE_EITHER.has(lower)) continue;
    if (article.charAt(0) === 'A') {
      // A capital “A” mid-sentence is usually a label (“Plan A”), so only check sentence starts.
      const before = ctx.text.slice(0, m.index).trimEnd();
      if (before && !/[.!?\n]$/.test(before)) continue;
    }
    const needsAn = ARTICLE_SILENT_H.has(lower) || (/^[aeiou]/i.test(lower) && !ARTICLE_CONSONANT_SOUND.test(lower));
    const expected = needsAn ? 'an' : 'a';
    if (article.toLowerCase() === expected) continue;
    hits.push({ start: m.index, end: m.index + article.length, suggestion: keepCase(article, expected) });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

function sentenceAround(text: string, start: number, end: number): string {
  let a = start;
  while (a > 0 && !/[.!?\n]/.test(text.charAt(a - 1))) a -= 1;
  let b = end;
  while (b < text.length && !/[.!?\n]/.test(text.charAt(b))) b += 1;
  if (b < text.length && /[.!?]/.test(text.charAt(b))) b += 1;
  return text.slice(a, b).trim();
}

/**
 * Runs every rule, keeps the strongest non-overlapping hit at each position,
 * and returns issues in text order.
 */
export function checkWriting(text: string): WritingIssue[] {
  if (!text.trim()) return [];
  const ctx: Ctx = { text, masked: maskForRules(text) };
  const candidates: { hit: Hit; rule: RuleDef; order: number }[] = [];
  RULES.forEach((rule, order) => {
    for (const hit of rule.find(ctx)) candidates.push({ hit, rule, order });
  });
  candidates.push(...articleCandidates(ctx));

  candidates.sort((a, b) => CONFIDENCE_RANK[a.rule.confidence] - CONFIDENCE_RANK[b.rule.confidence]
    || a.order - b.order || a.hit.start - b.hit.start);

  const chosen: typeof candidates = [];
  for (const candidate of candidates) {
    const { start, end } = candidate.hit;
    if (start < 0 || end > text.length || end <= start) continue;
    if (chosen.some(other => start < other.hit.end && other.hit.start < end)) continue;
    chosen.push(candidate);
  }
  chosen.sort((a, b) => a.hit.start - b.hit.start || a.hit.end - b.hit.end);

  return chosen.map(({ hit, rule }) => {
    const original = text.slice(hit.start, hit.end);
    const explanation = typeof rule.explanation === 'string' ? rule.explanation : rule.explanation(original, hit.suggestion);
    return {
      id: `${rule.id}:${hit.start}:${hit.end}`,
      ruleId: rule.id,
      category: rule.category,
      kind: rule.kind ?? 'mistake',
      topic: rule.topic,
      start: hit.start,
      end: hit.end,
      original,
      suggestion: hit.suggestion,
      confidence: rule.confidence,
      explanation,
      concept: rule.concept,
      example: rule.example,
      sentence: sentenceAround(text, hit.start, hit.end),
    };
  });
}

const ARTICLE_RULE: RuleBase = {
  id: 'article-choice', category: 'Grammar', topic: 'a / an', concept: 'Articles: a, an, the',
  confidence: 'certain', example: { wrong: 'She ate an apple and a orange.', right: 'She ate an apple and an orange.' },
  explanation: 'Use “an” before a vowel sound (an apple, an hour) and “a” before a consonant sound (a book, a university, a European).',
};

function articleCandidates(ctx: Ctx): { hit: Hit; rule: RuleDef; order: number }[] {
  const rule: RuleDef = { ...ARTICLE_RULE, find: () => [] };
  return articleHits(ctx).map(hit => ({ hit, rule, order: RULES.length }));
}

/** Applies one suggestion. Returns null when the issue is no longer current. */
export function applyWritingIssue(text: string, issue: WritingIssue): string | null {
  if (issue.suggestion === null) return null;
  const current = checkWriting(text).find(item => item.start === issue.start && item.end === issue.end
    && item.original === issue.original && item.suggestion === issue.suggestion);
  if (!current || current.suggestion === null) return null;
  return text.slice(0, issue.start) + current.suggestion + text.slice(issue.end);
}
