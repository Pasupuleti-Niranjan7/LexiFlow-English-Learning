export type GreekWord = { id: string; word: string; roots: string; meaning: string; example: string };
export type DailyGreekRecord = { wordId: string; refreshedAt: number; previousWordId: string | null };

/** Curated Greek-derived English vocabulary with transparent component/root explanations. */
export const GREEK_WORDS: readonly GreekWord[] = [
  { id: 'biology', word: 'Biology', roots: 'bios (life) + -logia (study)', meaning: 'The study of living organisms and life processes.', example: 'She chose biology because she wanted to understand how living systems work.' },
  { id: 'democracy', word: 'Democracy', roots: 'demos (people) + kratos (power or rule)', meaning: 'A system of government in which people have a role in choosing leaders or making decisions.', example: 'The class discussed how citizens participate in a democracy.' },
  { id: 'telephone', word: 'Telephone', roots: 'tele (far) + phone (sound or voice)', meaning: 'A device or system used to communicate with someone at a distance.', example: 'Please telephone the office before you arrive.' },
  { id: 'microscope', word: 'Microscope', roots: 'mikros (small) + skopein (to look at)', meaning: 'An instrument used to see objects too small to be viewed clearly with the unaided eye.', example: 'The students observed the cells through a microscope.' },
  { id: 'geography', word: 'Geography', roots: 'geo (earth) + graphein (to describe or write)', meaning: 'The study of places, environments, and the relationships between people and their surroundings.', example: 'Geography helps us understand how landscapes influence communities.' },
  { id: 'philosophy', word: 'Philosophy', roots: 'philo (love) + sophia (wisdom)', meaning: 'The study of fundamental questions about knowledge, reality, and values.', example: 'He enjoys reading philosophy and discussing difficult questions.' },
  { id: 'photograph', word: 'Photograph', roots: 'photo (light) + graphein (to draw or write)', meaning: 'An image made by recording light, usually with a camera.', example: 'She took a photograph of the old bridge.' },
  { id: 'telescope', word: 'Telescope', roots: 'tele (far) + skopein (to look at)', meaning: 'An instrument that makes distant objects appear nearer, especially in astronomy.', example: 'We used a telescope to observe the moon.' },
  { id: 'chronology', word: 'Chronology', roots: 'chronos (time) + -logia (account or study)', meaning: 'The arrangement of events in the order in which they happened.', example: 'The report presents a clear chronology of the events.' },
  { id: 'psychology', word: 'Psychology', roots: 'psyche (mind or soul) + -logia (study)', meaning: 'The scientific study of the mind and behaviour.', example: 'She is studying psychology at university.' },
  { id: 'hydrology', word: 'Hydrology', roots: 'hydor (water) + -logia (study)', meaning: 'The study of water on Earth, including its movement and distribution.', example: 'Hydrology is important when planning water resources.' },
  { id: 'zoology', word: 'Zoology', roots: 'zoion (animal) + -logia (study)', meaning: 'The branch of biology concerned with animals.', example: 'His zoology course includes the study of animal behaviour.' },
  { id: 'autobiography', word: 'Autobiography', roots: 'autos (self) + bios (life) + graphein (write)', meaning: 'The story of a person’s life written by that person.', example: 'The singer published an autobiography about her career.' },
  { id: 'thermometer', word: 'Thermometer', roots: 'therme (heat) + metron (measure)', meaning: 'An instrument used to measure temperature.', example: 'The nurse checked his temperature with a thermometer.' },
  { id: 'astronomy', word: 'Astronomy', roots: 'astron (star) + -nomia (arrangement or law)', meaning: 'The scientific study of celestial objects and the universe.', example: 'Astronomy explores planets, stars, and galaxies.' },
];

export const DAILY_GREEK_KEY = 'lexiflow-daily-greek-word-v1';
export const GREEK_REFRESH_MS = 24 * 60 * 60 * 1000;

function parseRecord(raw: string | null): DailyGreekRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const value = parsed as Record<string, unknown>;
    if (typeof value.wordId !== 'string' || !GREEK_WORDS.some(word => word.id === value.wordId)) return null;
    if (typeof value.refreshedAt !== 'number' || !Number.isFinite(value.refreshedAt) || value.refreshedAt < 0) return null;
    return { wordId: value.wordId, refreshedAt: value.refreshedAt, previousWordId: typeof value.previousWordId === 'string' ? value.previousWordId : null };
  } catch { return null; }
}

export function dailyGreekWordAt(now = Date.now(), storage: Storage | null = safeStorage()): { word: GreekWord; record: DailyGreekRecord; refreshed: boolean } | null {
  if (!storage) return null;
  let previous: DailyGreekRecord | null = null;
  try { previous = parseRecord(storage.getItem(DAILY_GREEK_KEY)); } catch { return null; }
  if (previous && (now < previous.refreshedAt || now - previous.refreshedAt < GREEK_REFRESH_MS)) {
    const word = GREEK_WORDS.find(item => item.id === previous!.wordId);
    return word ? { word, record: previous, refreshed: false } : null;
  }
  const currentIndex = previous ? GREEK_WORDS.findIndex(item => item.id === previous!.wordId) : -1;
  const next = GREEK_WORDS[(currentIndex + 1) % GREEK_WORDS.length];
  const record: DailyGreekRecord = { wordId: next.id, refreshedAt: now, previousWordId: previous?.wordId ?? null };
  try { storage.setItem(DAILY_GREEK_KEY, JSON.stringify(record)); }
  catch { return null; }
  return { word: next, record, refreshed: true };
}

function safeStorage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
