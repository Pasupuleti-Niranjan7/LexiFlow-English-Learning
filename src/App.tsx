import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, CSSProperties, FormEvent } from 'react';
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, BookOpen, Bookmark, Check, CheckCheck,
  ChevronDown, ChevronRight, CircleAlert, CircleCheck, Clock3, Flame, GraduationCap, Headphones,
  Home, Layers3, Lightbulb, ListChecks, Moon, NotebookPen, RotateCcw, Search, Settings, Sparkles,
  Sun, Target, Volume2, X, Zap, Menu, Brain, Library, PenLine, ChartNoAxesCombined, CalendarDays, Palette,
  BookMarked, Trash2, Download, Upload, Quote, ArrowUpRight, BookOpenText
} from 'lucide-react';
import { grammarLessons, quizQuestions, vocabulary, type VocabularyWord, type QuizQuestion, type WordContext } from './data/content';
import { initialState, loadStartupState, saveAppState, clearLocalData, listRecoveryKeys, isResetInProgress, localDayKey, RECOVERY_PREFIX, type AppState, type ReviewRecord, type SaveResult } from './lib/storage';
import { planRestore, restoreConfirmation, type RestorePlan } from './lib/backup';
import { fetchRandomWord, isDuplicateWord } from './lib/dictionary';
import { lookupWord, type DictionaryEntry, type LookupResult, type RelatedWordEntry } from './lib/dictionaryService';
import { completeVocabularyRecord, enrichWordFromEntry, findExistingWord, newWordFromEntry, newWordsToSave, passageSentence, sentenceAround, visiblePhonetic, visibleType, wordFromSelection } from './lib/vocabularyEnrichment';
import { DailySuggestionCard, DictionaryEntryView, RelatedWordsDialog, SavedWordDetails, WordReviewDialog, WordSearchBox, type ExistingWord } from './components/DictionaryUI';
import { dailyWordDeps, dismissDailyWord, ensureDailyWord, planDailySave, todayKey as currentDayKey, writeDailyWord, type DailyWordRecord } from './lib/dailyWord';
import { readingLibrary, dailyActivityBank, grammarDailySentences, type ReadingItem } from './data/learning';
import { DAILY_TOTAL, dayNumber, planDailySession, presentOptions, loadDailyHistory, saveDailyHistory, type DailySession } from './lib/dailyPractice';
import { DAILY_READING_COUNT, dailyReadingIds } from './lib/dailyReading';
import { sortVocabularyWords, VOCABULARY_SORT_OPTIONS, type VocabularySortMode } from './lib/vocabularySort';
import { UnlimitedPractice } from './components/UnlimitedPractice';
import { PracticeHistory } from './components/PracticeHistory';
import { BookshelfPage } from './bookshelf/components/BookshelfPage';
import { getBookshelfRepository } from './bookshelf/useBookshelf';
import { isBookshelfError } from './bookshelf/errors';
import type { BookshelfBackup } from './bookshelf/backupData';
import { loadPracticeStore, savePracticeStore, type PracticeCompletion } from './lib/practiceSession';
import { checkWriting, applyWritingIssue, type WritingIssue } from './lib/writingCheck';
import { assessWritingQuality } from './lib/writingQuality';
import { grammarLinkForRule } from './lib/writingLessons';
import { HighlightedDraft, WritingLegend, WritingQualityPanel } from './components/WritingTools';
import { LearningSectionsPage, DailyGreekWordsPage, type SectionPage } from './components/LearningSections';
import { VocabularyEditor, type VocabularyEdits } from './components/VocabularyEditor';
import { loadLearningContent, saveLearningContent, addRelationItem, addPhraseItem, removeLearningItem, type LearningContentState, type RelationLearningItem, type PhraseLearningItem, type RelationSection, type PhraseSection } from './lib/learningContent';

type Page = 'home' | 'vocabulary' | 'dictionary' | 'grammar' | 'practice' | 'revision' | 'reading' | 'bookshelf' | 'writing' | 'progress' | 'settings' | 'synonyms' | 'antonyms' | 'idioms' | 'phrasal-verbs' | 'sentence-arrangement' | 'paragraph-arrangement' | 'greek-words';
type NavItem = { id: Page; label: string; icon: typeof Home; group?: string };
const navItems: NavItem[] = [
  { id:'home', label:'Overview', icon:Home, group:'LEARN' },
  { id:'vocabulary', label:'Vocabulary', icon:BookOpen },
  { id:'dictionary', label:'Dictionary & discover', icon:BookMarked },
  { id:'synonyms', label:'Synonyms', icon:BookOpen },
  { id:'antonyms', label:'Antonyms', icon:BookOpen },
  { id:'idioms', label:'Idioms', icon:Quote },
  { id:'phrasal-verbs', label:'Phrasal Verbs', icon:Layers3 },
  { id:'greek-words', label:'Daily Greek Words', icon:Sparkles },
  { id:'grammar', label:'Grammar', icon:GraduationCap },
  { id:'practice', label:'Practice & tests', icon:ListChecks, group:'PRACTISE' },
  { id:'sentence-arrangement', label:'Sentence Arrangement', icon:ListChecks },
  { id:'paragraph-arrangement', label:'Paragraph Arrangement', icon:Layers3 },
  { id:'revision', label:'Smart revision', icon:RotateCcw },
  { id:'reading', label:'Reading', icon:Library, group:'MORE' },
  { id:'bookshelf', label:'Bookshelf', icon:BookOpenText },
  { id:'writing', label:'Writing studio', icon:PenLine },
  { id:'progress', label:'My progress', icon:ChartNoAxesCombined },
];

const IconButton = ({ children, onClick, label, className = '' }: { children:ReactNode; onClick:()=>void; label:string; className?:string }) => (
  <button className={`icon-button ${className}`} onClick={onClick} aria-label={label} title={label}>{children}</button>
);

function saveErrorMessage(result: SaveResult): string | null {
  if (result.ok || result.reason === 'resetting') return null;
  return result.reason === 'quota'
    ? 'Browser storage is full, so your latest changes are kept only for this visit. Your last saved progress is intact. Export a backup, or free up space in this browser, then choose Try again.'
    : 'Browser storage is unavailable, so your latest changes are kept only for this visit. Your last saved progress is intact. Choose Try again to retry.';
}

function App() {
  const [startup] = useState(() => loadStartupState(new Set(vocabulary.map(word => word.id))));
  const [data, setData] = useState<AppState>(() => startup.state);
  const [learningLoad] = useState(() => loadLearningContent());
  const [learningContent, setLearningContent] = useState<LearningContentState>(() => learningLoad.state);
  const [learningStorageNotice, setLearningStorageNotice] = useState<string | null>(learningLoad.notice);
  const [storageNotice, setStorageNotice] = useState<string | null>(startup.notice);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [page, setPage] = useState<Page>('home');
  const [search, setSearch] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedWord, setSelectedWord] = useState<VocabularyWord | null>(null);
  const [quiz, setQuiz] = useState<QuizQuestion[] | null>(null);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizChoice, setQuizChoice] = useState<number | null>(null);
  const [quizChecked, setQuizChecked] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<number[]>([]);
  const [quizFinished, setQuizFinished] = useState(false);
  const [quizMode, setQuizMode] = useState('Mixed practice');
  const [flashIndex, setFlashIndex] = useState(0);
  const [flashFlipped, setFlashFlipped] = useState(false);
  const [reviewSessionIds, setReviewSessionIds] = useState<string[] | null>(null);
  const [reviewCompleted, setReviewCompleted] = useState(false);
  const [readingAnswers, setReadingAnswers] = useState<Record<number,number>>({});
  const [readingSubmitted, setReadingSubmitted] = useState(false);
  const [writingText, setWritingText] = useState(() => data.writingDraft);
  const [writingChecked, setWritingChecked] = useState(false);
  const [wordFilter, setWordFilter] = useState('All');
  const [grammarOpen, setGrammarOpen] = useState<string | null>('present-simple');
  const [toast, setToast] = useState('');
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const builtInWords = useMemo(() => vocabulary.map(word => data.wordOverrides.find(override => override.id === word.id) ?? word), [data.wordOverrides]);
  const allWords = useMemo(() => [...builtInWords.filter(word => !data.hiddenWordIds.includes(word.id)), ...data.customWords], [builtInWords, data.customWords, data.hiddenWordIds]);

  useEffect(() => {
    if (!startup.canPersist) return;
    const result = saveAppState(data);
    setSaveError(result.ok ? null : saveErrorMessage(result));
  }, [data]);
  useEffect(() => {
    if (!learningLoad.canPersist) return;
    if (!saveLearningContent(learningContent)) setLearningStorageNotice('Learning-section changes could not be saved in this browser.');
    else setLearningStorageNotice(null);
  }, [learningContent, learningLoad.canPersist]);
  // Daily suggestion: one word per day, shown for review. It is never added to My Words automatically.
  const [dailyWord, setDailyWord] = useState<DailyWordRecord | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active || isResetInProgress()) return;
      void ensureDailyWord(currentDayKey(), dailyWordDeps).then(record => {
        if (active) setDailyWord(record);
      });
    };
    refresh();
    // Re-check when the app is shown again, so a new day gets a new suggestion without a reload.
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  function retryDailyWord() {
    if (isResetInProgress()) return;
    void ensureDailyWord(currentDayKey(), dailyWordDeps, { retry: true }).then(setDailyWord);
  }
  function saveDailySuggestion(record: DailyWordRecord, entry: DictionaryEntry) {
    const outcome = planDailySave(record, entry, !!findWord(entry.word), takenIds);
    if (outcome.add) saveNewWords([outcome.add]);
    else notify(`“${entry.word}” is already in My Words`);
    writeDailyWord(outcome.record);
    setDailyWord(outcome.record);
  }
  function dismissDailySuggestion(record: DailyWordRecord) {
    const next = dismissDailyWord(record);
    writeDailyWord(next);
    setDailyWord(next);
  }
  useEffect(() => { document.documentElement.dataset.theme = data.theme; }, [data.theme]);
  const [backgroundTone, setBackgroundTone] = useState(() => localStorage.getItem('lexiflow-background-tone') || 'violet');
  useEffect(() => { document.documentElement.dataset.backdrop = backgroundTone; localStorage.setItem('lexiflow-background-tone', backgroundTone); }, [backgroundTone]);
  function cycleBackground() { setBackgroundTone(current => current === 'violet' ? 'ocean' : current === 'ocean' ? 'rose' : 'violet'); }
  useEffect(() => {
    const handleInstall = (event: Event) => { event.preventDefault(); setInstallPrompt(event); };
    window.addEventListener('beforeinstallprompt', handleInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleInstall);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const handleKeys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.top-search input')?.focus();
      }
      if (event.key === 'Escape') { setMobileMenu(false); setSelectedWord(null); }
    };
    window.addEventListener('keydown', handleKeys);
    return () => window.removeEventListener('keydown', handleKeys);
  }, []);

  const todayKey = localDayKey();
  const savedWordObjects = useMemo(() => data.savedWords.map(id => allWords.find(w => w.id === id)).filter(Boolean) as VocabularyWord[], [data.savedWords, allWords]);
  const dueWords = useMemo(() => savedWordObjects.filter(w => !data.reviews[w.id] || data.reviews[w.id].dueAt <= Date.now()), [savedWordObjects, data.reviews]);
  const quizAverage = data.quizHistory.length ? Math.round(data.quizHistory.reduce((sum,q)=>sum+q.percentage,0)/data.quizHistory.length) : 0;
  const dailyCompletedToday = data.lastActiveDay === todayKey ? data.dailyCompleted : 0;
  const todayPercent = Math.min(100, Math.round((dailyCompletedToday / Math.max(1,data.dailyGoal)) * 100));

  function update(patch: Partial<AppState>) { setData(prev => ({ ...prev, ...patch })); }
  function retrySave() {
    const result = saveAppState(data);
    setSaveError(result.ok ? null : saveErrorMessage(result));
    if (result.ok) notify('Your progress is saved');
  }
  function notify(message:string) { setToast(message); }
  function openGrammarLesson(id:string) { setGrammarOpen(id); go('grammar'); }
  function go(next:Page) {
    setPage(next); setMobileMenu(false); setSearch('');
    if (next === 'revision') { setReviewSessionIds(dueWords.map(w=>w.id)); setReviewCompleted(false); setFlashIndex(0); setFlashFlipped(false); }
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function markActivity(points = 5) {
    setData(prev => {
      const today = localDayKey();
      let streak = prev.streak;
      if (prev.lastActiveDay !== today) {
        const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
        streak = prev.lastActiveDay === localDayKey(yesterday) ? prev.streak + 1 : 1;
      }
      const dailyBase = prev.lastActiveDay === today ? prev.dailyCompleted : 0;
      const activityByDate = { ...prev.activityByDate, [today]: (prev.activityByDate[today] || 0) + points };
      return { ...prev, dailyCompleted: Math.min(prev.dailyGoal, dailyBase + points), activityByDate, lastActiveDay: today, streak };
    });
  }
  // Called once per completed Unlimited Practice session. XP follows the existing quiz rule
  // (10 points per completed session); nothing is awarded for merely viewing a question.
  function recordPracticeSession(completion: PracticeCompletion) {
    const record = { date: completion.completedAt, score: completion.score, total: completion.total, percentage: completion.percentage, mode: completion.mode };
    const newIds = new Set(completion.mistakes.map(m => m.questionId));
    update({
      quizHistory: [record, ...data.quizHistory].slice(0, 50),
      mistakes: [...completion.mistakes, ...data.mistakes.filter(m => !newIds.has(m.questionId))].slice(0, 50),
    });
    markActivity(10);
  }
  function addManualWord(input:{word:string;meaning:string;type:string;example:string;note:string;telugu:string}) {
    const cleanWord=input.word.trim();
    if (!cleanWord || !input.meaning.trim()) { notify('Enter a word and its meaning first'); return; }
    if (isDuplicateWord(cleanWord, [...builtInWords, ...data.customWords])) { notify('That word is already in your library'); return; }
    const word=newWordFromEntry(cleanWord,null,{category:'My words',fallbackMeaning:input.meaning.trim(),fallbackType:input.type.trim(),fallbackTelugu:input.telugu.trim(),fallbackExamples:input.example.trim()?[input.example.trim()]:[],fallbackRealLifeSentences:input.example.trim()?[input.example.trim()]:[],note:input.note.trim(),takenIds});
    setData(prev=>({...prev,customWords:[...prev.customWords,word]}));
    notify(`“${cleanWord}” added to your vocabulary`);
  }

  // Shared vocabulary helpers for the Dictionary page and reading passages.
  const takenIds = useMemo(() => new Set([...builtInWords.map(word => word.id), ...data.customWords.map(word => word.id)]), [builtInWords, data.customWords]);
  // Synonyms and antonyms of the built-in and saved words feed the search suggestions. Nothing is saved from them.
  const localRelatedList = useMemo<RelatedWordEntry[]>(() => [...builtInWords.filter(item => !data.hiddenWordIds.includes(item.id)), ...data.customWords].flatMap(item => [
    ...item.synonyms.map(word => ({ word, relation: 'Synonym' as const, via: item.word })),
    ...item.antonyms.map(word => ({ word, relation: 'Antonym' as const, via: item.word })),
  ]), [builtInWords, data.customWords, data.hiddenWordIds]);
  const localWordList = useMemo(() => [...builtInWords.filter(word => !data.hiddenWordIds.includes(word.id)).map(word => word.word), ...data.customWords.map(word => word.word), ...readingLibrary.flatMap(item => item.vocabulary.map(entry => entry.word))], [builtInWords, data.customWords, data.hiddenWordIds]);
  function findWord(word:string):ExistingWord|null { return findExistingWord(word, builtInWords.filter(item => !data.hiddenWordIds.includes(item.id)), data.customWords); }
  // Lookups never save anything. Only this function adds words, and it skips duplicates.
  function saveNewWords(words:VocabularyWord[]) {
    const normalized = words.map(completeVocabularyRecord);
    const fresh = newWordsToSave(normalized, builtInWords, data.customWords);
    if (fresh.length) {
      setData(prev => {
        const kept = newWordsToSave(fresh, builtInWords, prev.customWords);
        return kept.length ? { ...prev, customWords: [...prev.customWords, ...kept] } : prev;
      });
    }
    notify(fresh.length === 0 ? 'Those words are already in your library' : fresh.length === 1 ? `“${fresh[0].word}” saved to My Words` : `${fresh.length} words saved to My Words`);
  }
  // Fills empty dictionary fields only. Meanings, notes, categories, and reading context are kept.
  function enrichWordById(id:string, entry:DictionaryEntry) {
    const base = builtInWords.find(word => word.id === id);
    setData(prev => {
      if (prev.customWords.some(word => word.id === id)) return { ...prev, customWords: prev.customWords.map(word => word.id === id ? enrichWordFromEntry(word, entry) : word) };
      if (prev.wordOverrides.some(word => word.id === id)) return { ...prev, wordOverrides: prev.wordOverrides.map(word => word.id === id ? enrichWordFromEntry(word, entry) : word) };
      return base ? { ...prev, wordOverrides: [...prev.wordOverrides, enrichWordFromEntry(base, entry)] } : prev;
    });
  }
  function saveWordNote(id:string, note:string) {
    const base = builtInWords.find(word => word.id === id);
    setData(prev => {
      if (prev.customWords.some(word => word.id === id)) return { ...prev, customWords: prev.customWords.map(word => word.id === id ? { ...word, note } : word) };
      if (prev.wordOverrides.some(word => word.id === id)) return { ...prev, wordOverrides: prev.wordOverrides.map(word => word.id === id ? { ...word, note } : word) };
      return base ? { ...prev, wordOverrides: [...prev.wordOverrides, { ...base, note }] } : prev;
    });
    notify('Note saved');
  }
  function updateVocabularyRecord(id:string, edits:VocabularyEdits):boolean {
    const current = data.customWords.find(word => word.id === id) ?? data.wordOverrides.find(word => word.id === id) ?? builtInWords.find(word => word.id === id);
    if (!current) { notify('That vocabulary entry could not be found.'); return false; }
    const duplicate = findExistingWord(edits.word, builtInWords, data.customWords);
    if (duplicate && duplicate.word.id !== id) { notify(`“${edits.word}” is already in your vocabulary.`); return false; }
    const updated = completeVocabularyRecord({ ...current, ...edits, id: current.id });
    setData(prev => prev.customWords.some(word => word.id === id)
      ? { ...prev, customWords: prev.customWords.map(word => word.id === id ? updated : word) }
      : { ...prev, wordOverrides: [...prev.wordOverrides.filter(word => word.id !== id), updated] });
    notify(`“${edits.word}” updated.`);
    return true;
  }
  function addSectionRelation(section:RelationSection, item:Omit<RelationLearningItem,'id'|'createdAt'>) {
    const next = addRelationItem(learningContent, section, item);
    if (next === learningContent) { notify('That relationship is already saved.'); return; }
    setLearningContent(next);
    notify('Relationship saved to this section.');
  }
  function addSectionPhrase(section:PhraseSection, item:Omit<PhraseLearningItem,'id'|'createdAt'>) {
    const next = addPhraseItem(learningContent, section, item);
    if (next === learningContent) { notify('That phrase is already saved, or its meaning is missing.'); return; }
    setLearningContent(next);
    notify('Phrase saved to this section.');
  }
  function removeSectionItem(section:keyof LearningContentState, id:string) {
    setLearningContent(current => removeLearningItem(current, section, id));
    notify('Item removed from this learning section.');
  }
  function refreshFromDictionary(word:string) {
    return lookupWord(word).then(result => {
      if (result.status !== 'found') return;
      const found = result.entry;
      const base = builtInWords.find(item => item.word.toLowerCase() === word.toLowerCase());
      setData(prev => {
        if (prev.customWords.some(item => item.word.toLowerCase() === word.toLowerCase())) return { ...prev, customWords: prev.customWords.map(item => item.word.toLowerCase() === word.toLowerCase() ? enrichWordFromEntry(item, found) : item) };
        if (prev.wordOverrides.some(item => item.word.toLowerCase() === word.toLowerCase())) return { ...prev, wordOverrides: prev.wordOverrides.map(item => item.word.toLowerCase() === word.toLowerCase() ? enrichWordFromEntry(item, found) : item) };
        return base ? { ...prev, wordOverrides: [...prev.wordOverrides, enrichWordFromEntry(base, found)] } : prev;
      });
    });
  }
  // Reading passages save each word with its sentence and passage, then check the dictionary in the background.
  function collectPassageWords(passage:ReadingItem) {
    const fresh:VocabularyWord[] = [];
    const ids = new Set(takenIds);
    const toRefresh:string[] = [];
    for (const item of passage.vocabulary) {
      if (item.level !== 'Intermediate' && item.level !== 'Advanced') continue;
      const existing = findExistingWord(item.word, builtInWords, data.customWords);
      if (existing?.builtIn) continue;
      toRefresh.push(item.word);
      if (existing) continue;
      const located = passageSentence(passage.paragraphs, item.word);
      const word = newWordFromEntry(item.word, null, {
        category: 'Reading',
        fallbackMeaning: item.meaning,
        fallbackTelugu: item.telugu,
        context: { title: passage.title, sentence: located.sentence, location: located.location },
        takenIds: ids,
      });
      ids.add(word.id);
      fresh.push(word);
    }
    if (fresh.length) saveNewWords(fresh);
    for (const word of toRefresh) void refreshFromDictionary(word);
  }
  function removeCustomWord(word:VocabularyWord) {
    if (!allWords.some(item => item.id === word.id)) return;
    if (!window.confirm(`Remove “${word.word}” from your vocabulary? This also removes its review record.`)) return;
    setData(prev => ({
      ...prev,
      customWords: prev.customWords.filter(item => item.id !== word.id),
      wordOverrides: prev.wordOverrides.filter(item => item.id !== word.id),
      hiddenWordIds: vocabulary.some(item => item.id === word.id) ? [...new Set([...prev.hiddenWordIds, word.id])] : prev.hiddenWordIds,
      savedWords: prev.savedWords.filter(id => id !== word.id),
      learnedWords: prev.learnedWords.filter(id => id !== word.id),
      reviews: Object.fromEntries(Object.entries(prev.reviews).filter(([id]) => id !== word.id)),
    }));
    setSelectedWord(current => current?.id === word.id ? null : current);
    notify(`“${word.word}” removed from your vocabulary`);
  }
  function toggleSaveWord(word:VocabularyWord) {
    const exists = data.savedWords.includes(word.id);
    update({ savedWords: exists ? data.savedWords.filter(id=>id!==word.id) : [...data.savedWords,word.id] });
    if (!exists && !data.reviews[word.id]) update({ savedWords:[...data.savedWords,word.id], reviews:{...data.reviews,[word.id]:{dueAt:Date.now(),intervalDays:1,repetitions:0,lapses:0}} });
    notify(exists ? 'Removed from your vocabulary' : 'Saved to your vocabulary');
  }
  function markWordLearned(word:VocabularyWord) {
    update({ learnedWords: data.learnedWords.includes(word.id) ? data.learnedWords : [...data.learnedWords, word.id] });
    markActivity(3);
    notify('Word marked as learned');
  }
  function markLessonDone(id:string) {
    if (data.completedLessons.includes(id)) return;
    update({ completedLessons:[...data.completedLessons,id] });
    markActivity(5);
    notify('Lesson completed — nice work!');
  }
  function speak(text:string) {
    if (!('speechSynthesis' in window)) { notify('Speech is not supported in this browser'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US'; utterance.rate = 0.88;
    window.speechSynthesis.speak(utterance);
  }
  function startQuiz(mode='Mixed practice', ids?:string[]) {
    const pool = ids ? quizQuestions.filter(q=>ids.includes(q.id)) : mode === 'Vocabulary' ? quizQuestions.filter(q=>q.topic==='Vocabulary') : mode === 'Grammar' ? quizQuestions.filter(q=>q.topic!=='Vocabulary') : quizQuestions;
    const shuffled = [...pool].sort(()=>Math.random()-0.5).slice(0, Math.min(10,pool.length));
    setQuiz(shuffled); setQuizIndex(0); setQuizChoice(null); setQuizChecked(false); setQuizAnswers([]); setQuizFinished(false); setQuizMode(mode); go('practice');
  }
  function checkAnswer() {
    if (!quiz || quizChoice === null) return;
    setQuizChecked(true);
    const question = quiz[quizIndex];
    const answers = [...quizAnswers,quizChoice]; setQuizAnswers(answers);
    if (quizChoice !== question.answer) {
      const mistake = {questionId:question.id,selected:quizChoice,correct:question.answer,date:new Date().toISOString(),prompt:question.prompt,explanation:question.explanation};
      update({ mistakes:[mistake,...data.mistakes.filter(m=>m.questionId!==question.id).slice(0,49)] });
    }
  }
  function nextQuestion() {
    if (!quiz) return;
    if (quizIndex + 1 >= quiz.length) {
      const score = quiz.reduce((sum,q,i)=>sum + (quizAnswers[i] === q.answer ? 1 : 0),0);
      const record = {date:new Date().toISOString(),score,total:quiz.length,percentage:Math.round((score/quiz.length)*100),mode:quizMode};
      update({ quizHistory:[record,...data.quizHistory].slice(0,50) });
      markActivity(10); setQuizFinished(true); return;
    }
    setQuizIndex(i=>i+1); setQuizChoice(null); setQuizChecked(false);
  }
  function rateFlashcard(rating:'again'|'hard'|'good'|'easy') {
    const word = reviewWords[flashIndex]; if (!word) return;
    const current = data.reviews[word.id] || {dueAt:Date.now(),intervalDays:1,repetitions:0,lapses:0};
    const day = rating==='again' ? 1 : rating==='hard' ? Math.max(2,Math.round(current.intervalDays*1.2)) : rating==='good' ? Math.max(2,current.intervalDays*2) : Math.max(4,current.intervalDays*3);
    const nextReview:ReviewRecord = {dueAt:Date.now()+day*24*60*60*1000,intervalDays:day,repetitions:current.repetitions+(rating==='again'?0:1),lapses:current.lapses+(rating==='again'?1:0)};
    update({ reviews:{...data.reviews,[word.id]:nextReview} });
    markActivity(2);
    const currentSession = reviewSessionIds ?? reviewWords.map(w=>w.id);
    const remaining = currentSession.filter(id=>id!==word.id);
    setReviewSessionIds(remaining); setFlashIndex(0); setFlashFlipped(false);
    if (remaining.length===0) { setReviewCompleted(true); notify('Review session complete!'); }
  }

  const reviewWords = (reviewSessionIds ?? savedWordObjects.map(w=>w.id)).map(id=>allWords.find(w=>w.id===id)).filter(Boolean) as VocabularyWord[];
  const customWordIds = new Set(data.customWords.map(w => w.id));
  const filteredWords = allWords.filter(w => {
    const matchesSearch = `${w.word} ${w.meaning} ${w.detail} ${w.telugu || ''} ${w.category} ${w.synonyms.join(' ')} ${w.antonyms.join(' ')}`.toLowerCase().includes(search.trim().toLowerCase());
    // "My words" must match user-created entries by membership in customWords, not by category text:
    // dictionary/reading-collected custom words carry category 'From dictionary', not 'My words'.
    const matchesFilter = wordFilter==='All' || (wordFilter==='My words' ? customWordIds.has(w.id) : w.category===wordFilter || w.level===wordFilter);
    return matchesSearch && matchesFilter;
  });

  // The card always shows the saved copy, so enrichment and notes appear without reopening it.
  const modalWord = selectedWord ? (data.customWords.find(word => word.id === selectedWord.id) ?? data.wordOverrides.find(word => word.id === selectedWord.id) ?? selectedWord) : null;
  const headerTitle:Record<Page,string> = {home:'Your learning space',vocabulary:'Build your vocabulary',dictionary:'Find, compare, and collect words',grammar:'Make grammar click',practice:'Practice makes progress',revision:'A little review goes a long way',reading:'Read, notice, understand',bookshelf:'Your books, all on this device',writing:'Find your words',progress:'Your progress, made visible',settings:'Make LexiFlow yours',synonyms:'Synonyms',antonyms:'Antonyms',idioms:'Idioms', 'phrasal-verbs':'Phrasal Verbs','sentence-arrangement':'Sentence Arrangement','paragraph-arrangement':'Paragraph Arrangement','greek-words':'Daily Greek Words'};
  const pageSubtitle:Record<Page,string> = {home:'A little progress every day adds up.',vocabulary:'Discover useful words and make them part of your everyday English.',dictionary:'Look up simple and detailed meanings from more than one dictionary source.',grammar:'Clear explanations, practical examples, and rules you can use.',practice:'Test what you know. Learn from every answer.',revision:'Bring important words back before you forget them.',reading:'Build fluency one thoughtful page at a time.',bookshelf:'Import EPUB and PDF books and pick up where you left off.',writing:'Practise expressing your ideas with confidence.',progress:'See what is working and what to practise next.',settings:'Your goals, preferences, and personal learning space.',synonyms:'Search dictionary relationships and save the ones that matter.',antonyms:'Build an accurate collection of opposite meanings.',idioms:'Collect idioms with explanations, Telugu meanings, and examples.','phrasal-verbs':'Build your own phrasal-verb reference.','sentence-arrangement':'Practise creating natural, grammatical sentence order.','paragraph-arrangement':'Practise organising ideas into logical paragraphs.','greek-words':'Learn one Greek-root English word every 24 hours.'};

  return (
    <div className="app-shell">
      <div className="ambient ambient-one"/><div className="ambient ambient-two"/>
      <aside className={`sidebar ${mobileMenu?'sidebar-open':''}`}>
        <div className="brand-row">
          <div className="brand-mark"><span>l</span><i/></div>
          <div><div className="brand-name">lexiflow<span>.</span></div><div className="brand-caption">ENGLISH, IN MOTION</div></div>
          <IconButton className="close-mobile" label="Close navigation" onClick={()=>setMobileMenu(false)}><X size={18}/></IconButton>
        </div>
        <div className="sidebar-profile glass-soft">
          <div className="avatar">{data.displayName.slice(0,1).toUpperCase()}</div>
          <div className="profile-copy"><strong>{data.displayName}</strong><span>{data.level} learner</span></div>
          <span className="online-dot"/>
        </div>
        <nav className="side-nav">
          {navItems.map((item,index)=><div key={item.id}>
            {item.group && <div className="nav-group-label">{item.group}</div>}
            <button className={`nav-link ${page===item.id?'active':''}`} onClick={()=>go(item.id)}><item.icon size={18}/><span>{item.label}</span>{item.id==='revision' && dueWords.length>0 && <b className="nav-count">{dueWords.length}</b>}</button>
          </div>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="streak-card glass-soft"><div className="streak-icon"><Flame size={18}/></div><div><strong>{data.streak} day streak</strong><span>Keep your rhythm going</span></div><ArrowUpRight size={16}/></div>
          <button className={`nav-link ${page==='settings'?'active':''}`} onClick={()=>go('settings')}><Settings size={18}/><span>Settings</span></button>
          <div className="sidebar-footer">Small steps. Stronger English. <span>✦</span></div>
        </div>
      </aside>

      {mobileMenu && <button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setMobileMenu(false)} />}
      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left"><IconButton className="mobile-menu-button" label="Open navigation" onClick={()=>setMobileMenu(true)}><Menu size={20}/></IconButton><div className="breadcrumb">Workspace <ChevronRight size={13}/> <span>{navItems.find(n=>n.id===page)?.label || 'Settings'}</span></div></div>
          <div className="topbar-actions">
            <div className="top-search"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);if(e.target.value && page!=='vocabulary'){setPage('vocabulary');setMobileMenu(false);}}} onKeyDown={e=>{if(e.key==='Enter'&&search.trim())setPage('vocabulary');}} placeholder="Search words, meanings, Telugu..." aria-label="Search vocabulary"/><kbd>⌘ K</kbd></div>
            <IconButton label={data.theme==='dark'?'Switch to light theme':'Switch to dark theme'} onClick={()=>update({theme:data.theme==='dark'?'light':'dark'})}>{data.theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</IconButton>
            <IconButton label={`Change background colour (current: ${backgroundTone})`} onClick={cycleBackground}><Palette size={18}/></IconButton>
            <button className="top-avatar" onClick={()=>go('settings')}>{data.displayName.slice(0,1).toUpperCase()}</button>
          </div>
        </header>
        <div className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-dot"/> YOUR PERSONAL LEARNING SPACE</div><h1>{headerTitle[page]}</h1><p>{pageSubtitle[page]}</p></div><div className="date-pill"><CalendarDays size={15}/>{new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric'}).format(new Date())}</div></div>

          {page==='home' && <Dashboard data={data} dailyCompletedToday={dailyCompletedToday} todayPercent={todayPercent} quizAverage={quizAverage} dueCount={dueWords.length} onGo={go} onStartQuiz={startQuiz} onOpenWord={setSelectedWord}  />}
          {page==='dictionary' && <DictionaryPage savedWords={data.customWords} localWords={localWordList} knownWords={allWords.map(word=>word.word)} localRelated={localRelatedList} findWord={findWord} takenIds={takenIds} onSaveWords={saveNewWords} onEnrichWord={enrichWordById} onOpen={setSelectedWord} onNotify={notify} onSpeak={speak} dailyWord={dailyWord} onDailySave={saveDailySuggestion} onDailyDismiss={dismissDailySuggestion} onDailyRetry={retryDailyWord} />}
          {(['synonyms','antonyms','idioms','phrasal-verbs','sentence-arrangement','paragraph-arrangement'] as Page[]).includes(page) && <LearningSectionsPage section={page==='phrasal-verbs'?'phrasalVerbs':page as SectionPage} relations={page==='synonyms'?learningContent.synonyms:learningContent.antonyms} phrases={page==='idioms'?learningContent.idioms:learningContent.phrasalVerbs} onAddRelation={addSectionRelation} onAddPhrase={addSectionPhrase} onRemoveRelation={removeSectionItem} onRemovePhrase={removeSectionItem} onActivity={markActivity} />}
          {page==='greek-words' && <DailyGreekWordsPage />}
          {page==='vocabulary' && <VocabularyPage words={filteredWords} savedIds={data.savedWords} learnedIds={data.learnedWords} filter={wordFilter} setFilter={setWordFilter} onOpen={setSelectedWord} onToggleSave={toggleSaveWord} onLearn={markWordLearned} onSpeak={speak} onAddWord={addManualWord} onRemoveWord={removeCustomWord} customWordIds={data.customWords.map(word=>word.id)} />}
          {page==='grammar' && <GrammarPage completed={data.completedLessons} open={grammarOpen} setOpen={setGrammarOpen} onComplete={markLessonDone} onPractice={()=>startQuiz('Grammar')} />}
          {page==='practice' && <PracticePage onPracticeComplete={recordPracticeSession} quiz={quiz} quizIndex={quizIndex} quizChoice={quizChoice} setQuizChoice={setQuizChoice} checked={quizChecked} answers={quizAnswers} finished={quizFinished} mode={quizMode} onStart={startQuiz} onExit={()=>{setQuiz(null);setQuizFinished(false);}} onCheck={checkAnswer} onNext={nextQuestion} onRetry={()=>startQuiz(quizMode)} mistakes={data.mistakes} onActivity={markActivity} />}
          {page==='revision' && <RevisionPage words={reviewWords} dueCount={dueWords.length} completed={reviewCompleted} index={flashIndex} flipped={flashFlipped} setFlipped={setFlashFlipped} onRate={rateFlashcard} onSaveCollection={()=>go('vocabulary')} />}
          {page==='reading' && <ReadingPage answers={readingAnswers} setAnswers={setReadingAnswers} submitted={readingSubmitted} setSubmitted={setReadingSubmitted} onSpeak={speak} onActivity={markActivity} library={{ findWord, takenIds, onSaveWords: saveNewWords, onEnrichWord: enrichWordById, onOpen: setSelectedWord, onCollectPassage: collectPassageWords }} />}
          {page==='bookshelf' && <BookshelfPage vocabulary={{ findWord, takenIds, onSaveWords: saveNewWords, isSavedWord: id => data.savedWords.includes(id), onToggleSaveWord: toggleSaveWord, onEnrichWord: enrichWordById, onSaveNote: saveWordNote, onSpeak: speak }} />}
          {page==='writing' && <WritingPage text={writingText} setText={value=>{setWritingText(value);update({writingDraft:value});}} checked={writingChecked} setChecked={setWritingChecked} onActivity={markActivity} onOpenLesson={openGrammarLesson} />}
          {page==='progress' && <ProgressPage data={data} dueCount={dueWords.length} onGo={go} />}
          {page==='settings' && <SettingsPage data={data} update={update} notify={notify} installPrompt={installPrompt} setInstallPrompt={setInstallPrompt} canPersist={startup.canPersist} />}

          <footer className="main-footer"><span>LEXIFLOW <b>✦</b></span><span>Made for steady progress, not perfection.</span></footer>
        </div>
      </main>


      {modalWord && <WordModal word={modalWord} custom={true} onEnrich={entry => enrichWordById(modalWord.id, entry)} onSaveNote={note => saveWordNote(modalWord.id, note)} onUpdate={edits => updateVocabularyRecord(modalWord.id, edits)} saved={data.savedWords.includes(modalWord.id)} learned={data.learnedWords.includes(modalWord.id)} onClose={()=>setSelectedWord(null)} onSave={()=>toggleSaveWord(modalWord)} onLearn={()=>markWordLearned(modalWord)} onSpeak={speak} />}
      {saveError && <div className="storage-banner glass-card" role="alert"><CircleAlert size={17}/><div><strong>Changes not saved</strong><p>{saveError}</p></div><button className="btn-secondary" onClick={retrySave}>Try again</button></div>}
      {!saveError && storageNotice && <div className="storage-banner glass-card" role="status"><CircleAlert size={17}/><div><strong>Saved data notice</strong><p>{storageNotice}</p></div><button className="btn-secondary" onClick={()=>setStorageNotice(null)}>Dismiss</button></div>}
      {learningStorageNotice && <div className="storage-banner glass-card" role="status"><CircleAlert size={17}/><div><strong>Learning-section storage notice</strong><p>{learningStorageNotice}</p></div><button className="btn-secondary" onClick={()=>setLearningStorageNotice(null)}>Dismiss</button></div>}
      {toast && <div className="toast"><CircleCheck size={17}/>{toast}</div>}
    </div>
  );
}

function Dashboard({data,dailyCompletedToday,todayPercent,quizAverage,dueCount,onGo,onStartQuiz,onOpenWord}:{data:AppState;dailyCompletedToday:number;todayPercent:number;quizAverage:number;dueCount:number;onGo:(p:Page)=>void;onStartQuiz:(mode?:string)=>void;onOpenWord:(w:VocabularyWord)=>void}) {
  const [,setQuoteTick] = useState(0);
  useEffect(()=>{const timer=window.setInterval(()=>setQuoteTick(Date.now()),5.5*60*60*1000);return()=>window.clearInterval(timer);},[]);
  const quotes = [{text:'The limits of my language mean the limits of my world.',author:'Ludwig Wittgenstein'},{text:'A different language is a different vision of life.',author:'Federico Fellini'},{text:'Learning never exhausts the mind.',author:'Leonardo da Vinci'},{text:'One language sets you in a corridor for life. Two languages open every door along the way.',author:'Frank Smith'}];
  const quote = quotes[Math.floor(Date.now()/(5.5*60*60*1000))%quotes.length];
  const allWords = [...vocabulary.map(word => data.wordOverrides.find(override => override.id === word.id) ?? word).filter(word => !data.hiddenWordIds.includes(word.id)), ...data.customWords];
  const recommended = allWords.filter(w=>!data.learnedWords.includes(w.id)).slice(0,3);
  const weekly = Array.from({length:7},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(6-i));const key=localDayKey(d);return {label:new Intl.DateTimeFormat('en',{weekday:'short'}).format(d).slice(0,1),value:data.activityByDate[key]||0,key};});
  const maxActivity=Math.max(10,...weekly.map(x=>x.value));
  const axisLabels=[maxActivity,Math.round(maxActivity*.75),Math.round(maxActivity*.5),Math.round(maxActivity*.25)];
  return <div className="dashboard-grid">
    <section className="hero-card glass-card">
      <div className="hero-content"><div className="hero-kicker"><Sparkles size={14}/> YOUR DAILY MOMENT</div><h2>One word today.<br/><em>A more confident you tomorrow.</em></h2><p>Make room for a little English practice. Your future self will thank you.</p><div className="hero-actions"><button className="btn-primary" onClick={()=>onGo('vocabulary')}>Explore vocabulary <ArrowRight size={16}/></button><button className="btn-quiet" onClick={()=>onStartQuiz('Daily challenge')}><Zap size={15}/> Daily challenge</button></div></div>
      <div className="hero-art" aria-hidden="true"><div className="art-orbit orbit-a"/><div className="art-orbit orbit-b"/><div className="art-book"><BookOpen size={50}/></div><div className="floating-word floating-one">curiosity</div><div className="floating-word floating-two">✦ growth</div><div className="floating-word floating-three">learn</div></div>
      <div className="hero-decoration">✳</div>
    </section>

    <section className="metric-row">
      <MetricCard icon={<BookOpen size={18}/>} label="Words in your library" value={data.savedWords.length.toString().padStart(2,'0')} meta="Saved to revisit" tone="violet"/>
      <MetricCard icon={<GraduationCap size={18}/>} label="Words mastered" value={data.learnedWords.length.toString().padStart(2,'0')} meta="Marked as learned" tone="mint"/>
      <MetricCard icon={<Target size={18}/>} label="Quiz average" value={`${quizAverage}%`} meta={data.quizHistory.length?`${data.quizHistory.length} attempts recorded`:'Your first test awaits'} tone="amber"/>
    </section>

    <section className="panel glass-card daily-panel"><div className="panel-heading"><div><div className="section-label">TODAY'S FOCUS</div><h3>Your daily rhythm</h3></div><span className="soft-tag"><Flame size={13}/> {data.streak} day streak</span></div><div className="daily-progress-layout"><div className="progress-ring" style={{'--progress':`${todayPercent*3.6}deg`} as CSSProperties}><div><strong>{todayPercent}%</strong><span>complete</span></div></div><div className="daily-copy"><strong>{dailyCompletedToday} of {data.dailyGoal} XP earned</strong><p>Small, repeatable sessions are more powerful than occasional marathons.</p><div className="progress-track"><span style={{width:`${todayPercent}%`}}/></div><button className="text-link" onClick={()=>onGo('practice')}>Continue today's plan <ArrowRight size={14}/></button></div></div><div className="today-steps"><div className="today-step"><span>01</span><div><strong>Warm up with a word</strong><small>Build your word bank</small></div><b>+3 XP</b></div><div className="today-step"><span>02</span><div><strong>Practise one grammar rule</strong><small>5 quick questions</small></div><b>+5 XP</b></div><div className="today-step"><span>03</span><div><strong>Review saved vocabulary</strong><small>{dueCount} words ready to revisit</small></div><b>+2 XP</b></div></div></section>

    <section className="panel glass-card activity-panel"><div className="panel-heading"><div><div className="section-label">YOUR CONSISTENCY</div><h3>This week</h3></div><button className="icon-link" onClick={()=>onGo('progress')}>Details <ArrowUpRight size={14}/></button></div><div className="week-chart"><div className="chart-y">{axisLabels.map((v,i)=><span key={i}>{v}</span>)}</div><div className="chart-columns">{weekly.map((day,i)=><div className="chart-column" key={day.key}><div className="chart-bar-wrap"><span className={`chart-bar ${i===6?'today':''}`} style={{height:`${day.value/maxActivity*100}%`}}/></div><small>{day.label}</small></div>)}</div></div><div className="chart-legend"><span><i/> Learning activity</span><b>Keep showing up <span>✦</span></b></div></section>

    <section className="panel glass-card revision-promo"><div className="revision-illustration"><div className="rev-card rev-back">A</div><div className="rev-card rev-front"><span>WORD OF THE DAY</span><strong>curious</strong><small>/ˈkjʊəriəs/</small></div><div className="rev-spark">✦</div></div><div className="revision-text"><div className="section-label">SMART REVISION</div><h3>Make it<br/>stick.</h3><p>{dueCount>0?`${dueCount} saved words are ready for a quick review.`:'Save words you want to remember, then revisit them here.'}</p><button className="btn-secondary" onClick={()=>onGo('revision')}>Start revising <ArrowRight size={15}/></button></div></section>

    <section className="panel glass-card recommended-panel"><div className="panel-heading"><div><div className="section-label">A GOOD PLACE TO START</div><h3>Words to discover</h3></div><button className="icon-link" onClick={()=>onGo('vocabulary')}>All words <ArrowRight size={14}/></button></div><div className="recommend-list">{recommended.map((word,i)=><button className="recommend-word" key={word.id} onClick={()=>onOpenWord(word)}><span className="word-letter">{word.word.slice(0,1)}</span><span className="recommend-info"><strong>{word.word}</strong><small>{word.type} · {word.category}</small></span><span className="recommend-meaning">{word.meaning}</span><ChevronRight size={16}/></button>)}</div></section>

    <section className="quote-card"><Quote size={21}/><p>“{quote.text}”</p><span>— {quote.author}</span><i>✳</i></section>
  </div>;
}

function MetricCard({icon,label,value,meta,tone}:{icon:ReactNode;label:string;value:string;meta:string;tone:string}) { return <div className="metric-card glass-card"><div className={`metric-icon ${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong><small>{meta}</small></div>; }

function DictionaryPage({savedWords,localWords,knownWords,localRelated,findWord,takenIds,onSaveWords,onEnrichWord,onOpen,onNotify,onSpeak,dailyWord,onDailySave,onDailyDismiss,onDailyRetry}:{savedWords:VocabularyWord[];localWords:string[];knownWords:string[];localRelated:RelatedWordEntry[];findWord:(word:string)=>ExistingWord|null;takenIds:ReadonlySet<string>;onSaveWords:(words:VocabularyWord[])=>void;onEnrichWord:(id:string,entry:DictionaryEntry)=>void;onOpen:(w:VocabularyWord)=>void;onNotify:(s:string)=>void;onSpeak:(text:string)=>void;dailyWord:DailyWordRecord|null;onDailySave:(record:DailyWordRecord,entry:DictionaryEntry)=>void;onDailyDismiss:(record:DailyWordRecord)=>void;onDailyRetry:()=>void}) {
  const [query,setQuery]=useState('');
  const [activeWord,setActiveWord]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [lookup,setLookup]=useState<LookupResult|null>(null);
  const [discovering,setDiscovering]=useState(false);
  const [error,setError]=useState('');
  const [review,setReview]=useState<string|null>(null);
  const [batch,setBatch]=useState<{words:string[];from:string;relation:'Synonym'|'Antonym'}|null>(null);
  useEffect(()=>{
    if(!activeWord){setLookup(null);return;}
    let live=true;
    setLookup(null);
    void lookupWord(activeWord).then(result=>{if(live)setLookup(result);});
    return ()=>{live=false;};
  },[activeWord,attempt]);
  function search(value:string){const word=value.trim();if(!word)return;setQuery(word);setError('');setActiveWord(word);setAttempt(n=>n+1);}
  async function discover(){
    setDiscovering(true);setError('');
    try{search(await fetchRandomWord(localWords));}
    catch(e){setError(e instanceof Error?e.message:'Could not fetch a new word. Check your internet connection.');}
    finally{setDiscovering(false);}
  }
  const busy=activeWord!==''&&lookup===null;
  const existingForReview=review?findWord(review):null;
  return <div className="page-stack dictionary-page">
    <section className="dictionary-hero glass-card"><div><span className="section-label">YOUR WORD DISCOVERY DESK</span><h2>One word.<br/><em>More clarity.</em></h2><p>Compare definitions, start with a simple meaning, then explore the detailed explanation.</p><div className="dictionary-source-note"><span>Free Dictionary API</span><span>Wiktionary</span></div></div><div className="dictionary-hero-icon"><BookMarked size={52}/><Sparkles size={20}/></div></section>
    <DailySuggestionCard record={dailyWord} alreadySaved={dailyWord?.word ? !!findWord(dailyWord.word) : false} onSave={entry=>{if(dailyWord)onDailySave(dailyWord,entry);}} onDismiss={()=>{if(dailyWord)onDailyDismiss(dailyWord);}} onRetry={onDailyRetry} onSpeak={onSpeak} />
    <section className="dictionary-search-panel glass-card"><div className="panel-heading"><div><div className="section-label">LOOK UP A WORD</div><h3>Dictionary search</h3></div><span className="soft-tag">Suggestions as you type</span></div><WordSearchBox value={query} onChange={setQuery} onSubmit={search} localWords={localWords} knownWords={knownWords} relatedWords={localRelated} busy={busy}/><button className="discover-button" onClick={()=>void discover()} disabled={discovering}><Sparkles size={16}/>{discovering?'Finding a word...':'Surprise me — fetch a new word'}</button>{error&&<div className="dictionary-error" role="alert"><CircleAlert size={16}/>{error}</div>}</section>
    {activeWord!==''&&(lookup===null?<section className="dictionary-result glass-card"><p className="muted-paragraph" role="status">Looking up “{activeWord}”…</p></section>
      :lookup.status==='found'?<DictionaryEntryView entry={lookup.entry} existing={findWord(lookup.entry.word)} onSave={()=>setReview(lookup.entry.word)} onOpenExisting={()=>{const found=findWord(lookup.entry.word);if(found)onOpen(found.word);}} onLookup={search} onSaveRelated={(words,relation)=>setBatch({words,from:lookup.entry.word,relation})} onSpeak={onSpeak}/>
      :<section className="dictionary-result glass-card dictionary-notice">{lookup.status==='unavailable'?<div className="dictionary-error" role="alert"><CircleAlert size={16}/>{lookup.message}</div>:<p className="muted-paragraph" role="status">{lookup.message}</p>}<p className="muted-paragraph">You can still save “{activeWord}” to My Words. It will be marked as pending until its details are found.</p><div className="review-actions"><button className="btn-primary" onClick={()=>setReview(activeWord)}>Review and save</button>{lookup.status==='unavailable'&&<button className="btn-secondary" onClick={()=>setAttempt(n=>n+1)}>Try again</button>}</div></section>)}
    {review!==null&&<WordReviewDialog word={review} existing={existingForReview} takenIds={takenIds} onSave={word=>{onSaveWords([word]);setReview(null);}} onOpenExisting={()=>{const found=findWord(review);setReview(null);if(found)onOpen(found.word);}} onEnrichExisting={entry=>{const found=findWord(review);if(found)onEnrichWord(found.word.id,entry);setReview(null);onNotify('Dictionary details added. Your notes were kept.');}} onSpeak={onSpeak} onClose={()=>setReview(null)}/>}
    {batch!==null&&<RelatedWordsDialog words={batch.words} from={batch.from} relation={batch.relation} existing={findWord} takenIds={takenIds} onSave={words=>{onSaveWords(words);setBatch(null);}} onClose={()=>setBatch(null)}/>}
    <section className="dictionary-search-panel glass-card"><div className="panel-heading"><div><div className="section-label">DAILY WORDS</div><h3>Five words worth knowing today</h3></div><span className="soft-tag">Refreshes daily</span></div><div className="dictionary-saved-list">{Array.from({length:5},(_,i)=>vocabulary[(Math.floor(Date.now()/86400000)*5+i)%vocabulary.length]).map(word=><button key={word.id} onClick={()=>onOpen(word)}><span><strong>{word.word}</strong><small>{word.meaning} · {word.telugu || 'Telugu meaning not yet added'}</small></span><ChevronRight size={17}/></button>)}</div></section>
    <section className="dictionary-search-panel glass-card"><div className="panel-heading"><div><div className="section-label">WORD BUILDING</div><h3>Greek & Latin roots</h3></div><span className="soft-tag">Learn word families</span></div><div className="root-grid">{[{root:'bio',origin:'Greek',meaning:'life',words:'biology · biography · biodiversity'},{root:'tele',origin:'Greek',meaning:'far / at a distance',words:'telephone · television · telescope'},{root:'graph',origin:'Greek',meaning:'write / record',words:'autograph · paragraph · graphic'},{root:'chron',origin:'Greek',meaning:'time',words:'chronology · chronic · synchronize'},{root:'port',origin:'Latin',meaning:'carry',words:'transport · portable · import'},{root:'dict',origin:'Latin',meaning:'say / speak',words:'predict · dictionary · contradict'},{root:'spect',origin:'Latin',meaning:'look / see',words:'inspect · spectator · perspective'},{root:'scrib / script',origin:'Latin',meaning:'write',words:'describe · manuscript · subscription'}].map(item=><article className="root-card" key={item.root}><span>{item.origin} root</span><h4>{item.root}</h4><strong>{item.meaning}</strong><p>{item.words}</p></article>)}</div><p className="grammar-search-hint">Tip: when you recognise a root, you can often make an educated guess about an unfamiliar word. Always confirm the meaning from context or a dictionary.</p></section>
    <section className="dictionary-search-panel glass-card"><div className="panel-heading"><div><div className="section-label">YOUR COLLECTION</div><h3>Words collected from the web</h3></div><span className="soft-tag">{savedWords.length} saved</span></div>{savedWords.length?<div className="dictionary-saved-list">{savedWords.slice().reverse().map(word=><button key={word.id} onClick={()=>onOpen(word)}><span><strong>{word.word}</strong><small>{word.meaning}</small></span><ChevronRight size={17}/></button>)}</div>:<p className="muted-paragraph">No web words saved yet. Search for a word or use “Surprise me” to collect one.</p>}</section>
  </div>;
}

function VocabularyPage({words,savedIds,learnedIds,filter,setFilter,onOpen,onToggleSave,onLearn,onSpeak,onAddWord,onRemoveWord,customWordIds}:{words:VocabularyWord[];savedIds:string[];learnedIds:string[];filter:string;setFilter:(v:string)=>void;onOpen:(w:VocabularyWord)=>void;onToggleSave:(w:VocabularyWord)=>void;onLearn:(w:VocabularyWord)=>void;onSpeak:(v:string)=>void;onAddWord:(v:{word:string;meaning:string;type:string;example:string;note:string;telugu:string})=>void;onRemoveWord:(w:VocabularyWord)=>void;customWordIds:string[]}) {
  const [localSearch,setLocalSearch] = useState('');
  const [sortMode,setSortMode] = useState<VocabularySortMode>('original');
  const [showAdd,setShowAdd] = useState(false);
  const [newWord,setNewWord] = useState({word:'',meaning:'',type:'',example:'',note:'',telugu:''});
  const visibleWords = sortVocabularyWords(words.filter(w => `${w.word} ${w.meaning} ${w.synonyms.join(' ')}`.toLowerCase().includes(localSearch.toLowerCase())),sortMode);
  const categories = ['All','Daily-use','Professional','Academic','Reading & fiction','Everyday & formal','Technology','My words','Beginner','Intermediate','Advanced'];
  function submitWord(e:FormEvent){e.preventDefault();if(!newWord.word.trim()||!newWord.meaning.trim())return;onAddWord(newWord);setNewWord({word:'',meaning:'',type:'',example:'',note:'',telugu:''});setShowAdd(false);}
  return <div className="page-stack">
    <div className="vocab-feature glass-card"><div><span className="section-label">WORD BY WORD</span><h2>Grow your<br/><em>word garden.</em></h2><p>Learn the meaning, hear the sound, and see how each word lives in a sentence.</p><div className="vocab-stats"><span><strong>{words.length}</strong> available words</span><span><strong>{savedIds.length}</strong> in your collection</span><span><strong>{learnedIds.length}</strong> learned</span></div></div><div className="vocab-feature-art"><div className="letter-orbit">Aa</div><span className="orbit-word ow-1">meaning</span><span className="orbit-word ow-2">context</span><span className="orbit-word ow-3">clarity</span></div></div>
    <div className="toolbar-row"><div><h3>Explore words</h3><p>Search the library or add a word you learned elsewhere.</p></div><div className="vocab-toolbar-actions"><div className="inline-search"><Search size={16}/><input value={localSearch} placeholder="Find a word..." aria-label="Find a word" onChange={e=>setLocalSearch(e.target.value)} /></div><button className="btn-primary" onClick={()=>setShowAdd(v=>!v)}><span>＋</span> Add word</button></div></div>
    {showAdd&&<form className="panel glass-card add-word-form" onSubmit={submitWord}><div className="panel-heading"><div><div className="section-label">PERSONAL VOCABULARY</div><h3>Add a word manually</h3></div><button type="button" className="icon-button" aria-label="Close add word form" onClick={()=>setShowAdd(false)}><X size={17}/></button></div><div className="add-word-grid"><label className="field-label">Word *<input autoFocus value={newWord.word} onChange={e=>setNewWord(v=>({...v,word:e.target.value}))} placeholder="e.g. resilient" maxLength={60} required/></label><label className="field-label">Part of speech<input value={newWord.type} onChange={e=>setNewWord(v=>({...v,type:e.target.value}))} placeholder="e.g. adjective"/></label><label className="field-label add-word-wide">Meaning *<textarea value={newWord.meaning} onChange={e=>setNewWord(v=>({...v,meaning:e.target.value}))} placeholder="Write a clear meaning..." rows={2} required/></label><label className="field-label add-word-wide">Telugu meaning<input value={newWord.telugu} onChange={e=>setNewWord(v=>({...v,telugu:e.target.value}))} placeholder="తెలుగు అర్థం"/></label><label className="field-label add-word-wide">Example sentence<input value={newWord.example} onChange={e=>setNewWord(v=>({...v,example:e.target.value}))} placeholder="e.g. She remained resilient after the setback."/></label><label className="field-label add-word-wide">Personal note<input value={newWord.note} onChange={e=>setNewWord(v=>({...v,note:e.target.value}))} placeholder="Add a grammar pattern, synonym, or memory tip..."/></label></div><div className="add-word-footer"><span className="muted-paragraph">Your word is saved on this device.</span><button className="btn-primary" type="submit" disabled={!newWord.word.trim()||!newWord.meaning.trim()}>Save word <Check size={15}/></button></div></form>}
    <div className="filter-chips">{categories.map(c=><button key={c} className={`filter-chip ${filter===c?'selected':''}`} onClick={()=>setFilter(c)}>{c}</button>)}</div>
    <div className="vocab-sort-row"><label className="vocab-sort-label" htmlFor="vocab-sort">Sort by</label><select id="vocab-sort" className="vocab-sort-select" value={sortMode} onChange={e=>setSortMode(e.target.value as VocabularySortMode)} aria-label="Sort vocabulary by">{VOCABULARY_SORT_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
    {visibleWords.length===0?<div className="empty-state glass-card"><Search size={24}/><h3>No matching words</h3><p>Try another search or category.</p></div>:<div className="vocab-grid">{visibleWords.map(word=><article className="word-card glass-card" key={word.id}><div className="word-card-top"><span className="level-label">{word.level}</span><div className="word-card-actions"><IconButton label={`Delete ${word.word} from vocabulary`} onClick={()=>onRemoveWord(word)}><Trash2 size={16}/></IconButton><IconButton label={savedIds.includes(word.id)?'Remove saved word':'Save word'} onClick={()=>onToggleSave(word)}>{savedIds.includes(word.id)?<Bookmark size={17} fill="currentColor"/>:<Bookmark size={17}/>}</IconButton></div></div><button className="word-main" onClick={()=>onOpen(word)}><h3>{word.word}</h3><span className="phonetic">{visiblePhonetic(word.phonetic)}{visiblePhonetic(word.phonetic)&&visibleType(word.type)&&<i> · </i>}{visibleType(word.type)}</span><p>{word.meaning}</p><div className="word-card-telugu"><strong>తెలుగు:</strong> {word.telugu || 'అర్థం ఇంకా జోడించలేదు'}</div></button><div className="word-card-bottom"><button className="sound-link" onClick={()=>onSpeak(word.word)}><Volume2 size={15}/> Listen</button><span className={`learned-pill ${learnedIds.includes(word.id)?'is-learned':''}`}>{learnedIds.includes(word.id)?'Learned':'Explore'} <ChevronRight size={13}/></span><button className="word-open-overlay" onClick={()=>onOpen(word)} aria-label={`Open ${word.word}`}/></div></article>)}</div>}
  </div>;
}

function WordModal({word,custom,onEnrich,onSaveNote,onUpdate,saved,learned,onClose,onSave,onLearn,onSpeak}:{word:VocabularyWord;custom:boolean;onEnrich:(entry:DictionaryEntry)=>void;onSaveNote:(note:string)=>void;onUpdate:(edits:VocabularyEdits)=>boolean;saved:boolean;learned:boolean;onClose:()=>void;onSave:()=>void;onLearn:()=>void;onSpeak:(v:string)=>void}) {
  const [editing,setEditing]=useState(false);
  const [enriching,setEnriching]=useState(false);
  const [enrichMessage,setEnrichMessage]=useState('');
  async function refreshDictionaryDetails(){
    setEnriching(true);setEnrichMessage('');
    try{const result=await lookupWord(word.word);if(result.status==='found'){onEnrich(result.entry);setEnrichMessage('Missing dictionary information was merged. Existing learner details were preserved.');}else setEnrichMessage(result.message||'No additional dictionary information was available.');}
    catch{setEnrichMessage('Dictionary lookup is unavailable right now.');}
    finally{setEnriching(false);}
  }
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="word-modal glass-card" role="dialog" aria-modal="true" aria-label={`${word.word} word details`}>
    <div className="modal-top"><span className="section-label">VOCABULARY CARD</span><div className="word-modal-head-actions">{custom&&!editing&&<><button className="btn-secondary" onClick={()=>void refreshDictionaryDetails()} disabled={enriching}>{enriching?'Checking…':'Refresh dictionary'}</button><button className="btn-secondary" onClick={()=>setEditing(true)}>Update entry</button></>}<IconButton label="Close" onClick={onClose}><X size={19}/></IconButton></div></div>
    {enrichMessage&&<p className="muted-paragraph" role="status">{enrichMessage}</p>}
    {editing ? <VocabularyEditor word={word} onSave={edits=>{if(onUpdate(edits))setEditing(false);}} onCancel={()=>setEditing(false)}/> : <>
      <div className="word-modal-title"><div><span className="level-label">{word.level} · {word.category}</span><h2>{word.word}</h2><p className="phonetic">{visiblePhonetic(word.phonetic)||'Pronunciation not supplied'}{visiblePhonetic(word.phonetic)&&visibleType(word.type)&&<span> · </span>}{visibleType(word.type)}</p></div><button className="sound-round" onClick={()=>onSpeak(word.word)}><Volume2 size={20}/></button></div>
      <div className="meaning-block"><span>MEANING</span><p>{word.meaning || 'Meaning not provided yet.'}</p><small>{word.detail}</small><div className="telugu-note"><strong>తెలుగు అర్థం:</strong> {word.telugu.trim() || 'Telugu meaning not provided yet.'}</div></div>
      <SavedWordDetails word={word} custom={custom} onEnrich={onEnrich} onSaveNote={onSaveNote} onSpeak={onSpeak}/>
      <div className="word-modal-columns"><div><span className="section-label">SYNONYMS</span><div className="tag-list">{word.synonyms.length ? word.synonyms.map(x=><span key={x}>{x}</span>) : <small>{word.synonymsStatus==='no-established-synonym'?'No direct synonym.':word.synonymsStatus==='not-listed'?'No synonym was listed by the dictionary sources checked.':'Synonyms have not been provided yet.'}</small>}</div></div><div><span className="section-label">ANTONYMS</span><div className="tag-list muted-tags">{word.antonyms.length ? word.antonyms.map(x=><span key={x}>{x}</span>) : <small>{word.antonymsStatus==='no-established-antonym'?'No direct antonym.':word.antonymsStatus==='not-listed'?'No antonym was listed by the dictionary sources checked.':'Antonyms have not been provided yet.'}</small>}</div></div></div>
      <div className="examples-block"><span className="section-label">EXAMPLES</span>{word.examples.length ? word.examples.map((ex,i)=><div className="example-line" key={i}><b>0{i+1}</b><p>{ex}</p><IconButton label="Listen to example" onClick={()=>onSpeak(ex)}><Volume2 size={14}/></IconButton></div>) : <small>No example sentence has been provided yet.</small>}</div>
      {(word.realLifeSentences?.length ?? 0)>0?<div className="examples-block"><span className="section-label">REAL-LIFE SENTENCES</span>{word.realLifeSentences!.map((ex,i)=><div className="example-line" key={i}><b>0{i+1}</b><p>{ex}</p></div>)}</div>:<div className="examples-block"><span className="section-label">REAL-LIFE SENTENCES</span><small>No real-life sentence has been captured yet.</small></div>}
      <div className="word-tip"><Lightbulb size={17}/><div><strong>Remember this</strong><p>{word.note || 'Add your own note when you want to remember a usage pattern.'}</p>{word.related&&<small>{word.related}</small>}</div></div>
      <div className="modal-actions"><button className="btn-secondary" onClick={onSave}>{saved?<Check size={16}/>:<Bookmark size={16}/>} {saved?'Saved to my words':'Save word'}</button><button className="btn-primary" onClick={onLearn}>{learned?'Already learned':'Mark as learned'} <CheckCheck size={16}/></button></div>
    </>}
  </div></div>;
}

function GrammarPage({completed,open,setOpen,onComplete,onPractice}:{completed:string[];open:string|null;setOpen:(v:string|null)=>void;onComplete:(id:string)=>void;onPractice:()=>void}) {
  const [query,setQuery]=useState('');
  const [level,setLevel]=useState('All levels');
  const groups = [...new Set(grammarLessons.map(l=>l.category))];
  const filtered = grammarLessons.filter(l=>`${l.title} ${l.category} ${l.summary} ${l.rule} ${l.structure.join(' ')}`.toLowerCase().includes(query.toLowerCase())&&(level==='All levels'||l.level===level));
  const resultGroups = groups.map(group=>({group,lessons:filtered.filter(l=>l.category===group)})).filter(x=>x.lessons.length);
  return <div className="page-stack"><div className="grammar-hero glass-card"><div><span className="section-label">GRAMMAR, MADE CLEAR</span><h2>Understand the rule.<br/><em>Use it naturally.</em></h2><p>Search a topic, understand when and why to use it, learn the sentence patterns, and compare correct and incorrect examples.</p></div><div className="grammar-progress"><div className="grammar-circle"><strong>{Math.round(completed.length/grammarLessons.length*100)}%</strong><span>complete</span></div><small>{completed.length} of {grammarLessons.length} lessons</small></div></div>
    <section className="grammar-search-panel glass-card"><div className="panel-heading"><div><div className="section-label">GRAMMAR TOPIC FINDER</div><h3>What do you want to understand?</h3></div><span className="soft-tag">{filtered.length} topics</span></div><div className="grammar-search-controls"><div className="grammar-search-input"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search: tenses, articles, do / does, conditionals..." aria-label="Search grammar topics"/></div><select value={level} onChange={e=>setLevel(e.target.value)} aria-label="Filter grammar by level"><option>All levels</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></div><p className="grammar-search-hint">Try a topic name, a grammar word, or a question keyword such as “negative”, “question”, or “past participle”.</p></section>
    <div className="toolbar-row"><div><h3>Your learning path</h3><p>Each lesson includes the rule, sentence forms, examples, common errors, and a practical tip.</p></div><button className="btn-secondary" onClick={onPractice}><ListChecks size={16}/> Test your grammar</button></div>
    {resultGroups.length?resultGroups.map(({group,lessons})=><div className="grammar-group" key={group}><div className="group-heading"><span>{group}</span><small>{lessons.length} matching lessons</small></div>{lessons.map((lesson,index)=><article className={`lesson-card glass-card ${open===lesson.id?'expanded':''}`} key={lesson.id}><button className="lesson-head" onClick={()=>setOpen(open===lesson.id?null:lesson.id)} aria-expanded={open===lesson.id}><span className={`lesson-number ${completed.includes(lesson.id)?'done':''}`}>{completed.includes(lesson.id)?<Check size={15}/>:String(index+1).padStart(2,'0')}</span><span className="lesson-info"><strong>{lesson.title}</strong><small>{lesson.summary}</small></span><span className="level-label">{lesson.level}</span><ChevronDown size={18}/></button>{open===lesson.id&&<div className="lesson-body"><div className="lesson-explain"><span className="section-label">1 · WHAT IT MEANS AND WHEN TO USE IT</span><p>{lesson.rule}</p></div><div className="structure-list"><span className="section-label">2 · SENTENCE FORMULA AND PATTERNS</span>{lesson.structure.map((s,i)=><div key={i}><code>{s}</code></div>)}</div><div className="lesson-examples"><span className="section-label">3 · CORRECT EXAMPLES — AND WHY THEY WORK</span>{lesson.examples.map((ex,i)=><div className="grammar-example" key={i}><Check size={15}/><div><strong>{ex.correct}</strong><p>{ex.explanation}</p></div></div>)}</div><div className="mistake-box"><span className="section-label">4 · COMMON MISTAKES AND CORRECTIONS</span>{lesson.mistakes.map((m,i)=><div className="mistake-row" key={i}><div><span className="wrong-label">INCORRECT</span><s>{m.wrong}</s></div><ArrowDownRight size={16}/><div><span className="right-label">CORRECT</span><strong>{m.right}</strong><small>{m.why}</small></div></div>)}</div><div className="grammar-deep-dive"><span className="section-label">5 · DEEPER UNDERSTANDING</span><h4>Why this rule matters</h4><p>{lesson.rule} Grammar is not a collection of isolated formulas: it shows how ideas connect and how a reader identifies the subject, action, time, and relationship in a sentence. When you understand the reason behind a form, you can use it in conversations, emails, interviews, and longer writing instead of memorising one example.</p><h4>How to understand the pattern</h4><ol><li><strong>Find the subject:</strong> identify who or what the sentence is about.</li><li><strong>Find the main verb:</strong> decide whether it describes an action, a state, or a relationship.</li><li><strong>Check the time and purpose:</strong> ask whether you are stating a fact, describing an ongoing action, asking a question, giving advice, or describing a possibility.</li><li><strong>Check supporting words:</strong> auxiliaries, articles, prepositions, and connectors must agree with the structure you intend.</li></ol><h4>Build your own examples</h4><div className="grammar-study-examples"><div><b>Statement</b><p>Write one clear affirmative sentence using this lesson's pattern.</p></div><div><b>Negative</b><p>Change the same idea into a negative sentence without changing its intended time.</p></div><div><b>Question</b><p>Turn the idea into a natural question and check the position of the auxiliary verb.</p></div><div><b>Real-life use</b><p>Write one example about your studies, daily routine, work, or a recent experience.</p></div></div><h4>Self-check questions</h4><ul><li>Can you explain why this structure is used instead of another one?</li><li>Can you recognise the same pattern in a paragraph or conversation?</li><li>Can you correct an incorrect example and explain the correction?</li><li>Can you create a new example without copying the lesson?</li></ul><div className="daily-sentence"><b>DAILY SENTENCE · {new Date().toLocaleDateString()}</b><p>{grammarDailySentences[Math.floor(Date.now()/86400000)%grammarDailySentences.length][Math.floor(Date.now()/86400000)%3]}</p><small>This example rotates automatically each day.</small></div></div><div className="lesson-tip"><Lightbulb size={16}/><p><strong>Remember:</strong> {lesson.tip}</p></div><div className="lesson-actions"><button className="btn-secondary" onClick={onPractice}>Practise grammar <ArrowRight size={15}/></button><button className="btn-primary" disabled={completed.includes(lesson.id)} onClick={()=>onComplete(lesson.id)}>{completed.includes(lesson.id)?'Completed': 'Mark lesson complete'} <Check size={15}/></button></div></div>}</article>)}</div>):<div className="empty-state glass-card"><Search size={24}/><h3>No grammar topic found</h3><p>Try a broader search such as “tense”, “verb”, “article”, or clear the level filter.</p><button className="btn-secondary" onClick={()=>{setQuery('');setLevel('All levels');}}>Clear search</button></div>}</div>;
}

const DAILY_CATEGORIES=['Phrasal verbs','Synonyms','Antonyms','Idioms','Sentence arrangement','Paragraph arrangement'];
function DailyPracticePanel({onActivity}:{onActivity:(n?:number)=>void}){
 const categories=DAILY_CATEGORIES;
 const [activeCategory,setActiveCategory]=useState(categories[0]);
 const dayKey=localDayKey();
 const key=`lexiflow-daily-practice-${dayKey}`;
 const [answers,setAnswers]=useState<Record<string,number>>({});
 const [checked,setChecked]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}});
 useEffect(()=>{localStorage.setItem(key,JSON.stringify(checked));},[checked,key]);
 const plan=useMemo<DailySession>(()=>planDailySession(dailyActivityBank,categories,dayKey,loadDailyHistory()),[dayKey]);
 useEffect(()=>{if(!plan.reused)saveDailyHistory(plan.history);},[plan]);
 const activities=plan.items;
 const optionsById=useMemo(()=>new Map(activities.map(a=>[a.id,presentOptions(a,dayKey)])),[activities,dayKey]);
 const visible=activities.filter(a=>a.type===activeCategory);
 const completedByCategory=categories.reduce<Record<string,number>>((acc,c)=>{acc[c]=activities.filter(a=>a.type===c&&checked.includes(a.id)).length;return acc;},{});
 return <section className="daily-practice glass-card"><div className="panel-heading"><div><span className="section-label">{DAILY_TOTAL} DAILY EXERCISES · SIX SKILLS</span><h3>Today's language workout</h3></div><span className="soft-tag">{checked.length}/{activities.length} completed</span></div><p className="muted-paragraph">Complete today's questions across the six skills. Your answers and explanations stay available during today's session.</p><div className="daily-category-tabs">{categories.map(category=><button key={category} className={activeCategory===category?'active':''} onClick={()=>setActiveCategory(category)}><span>{category}</span><b>{completedByCategory[category]}/{activities.filter(a=>a.type===category).length}</b></button>)}</div><div className="daily-practice-grid">{visible.map((a,i)=><article className="daily-activity" key={a.id}><span className="level-label">QUESTION {i+1} OF 5</span><h4>{a.title}</h4><p>{a.prompt}</p><div className="daily-activity-options">{(optionsById.get(a.id)??[]).map(option=>{const j=option.index;return <button key={j} disabled={checked.includes(a.id)} className={`${answers[a.id]===j?'chosen':''} ${checked.includes(a.id)&&j===a.answer?'correct':''} ${checked.includes(a.id)&&answers[a.id]===j&&j!==a.answer?'incorrect':''}`} onClick={()=>setAnswers(prev=>({...prev,[a.id]:j}))}>{option.text}</button>;})}</div>{checked.includes(a.id)&&<small className="daily-explanation">{answers[a.id]===a.answer?'Correct. ':'Review: '}{a.explanation}</small>}<button className="btn-secondary" disabled={answers[a.id]===undefined||checked.includes(a.id)} onClick={()=>{setChecked(prev=>[...prev,a.id]);if(answers[a.id]===a.answer)onActivity(2);}}>Check answer</button></article>)}</div><div className="daily-category-footer"><span>{completedByCategory[activeCategory]} of {visible.length} completed in {activeCategory.toLowerCase()}.</span>{categories.indexOf(activeCategory)<categories.length-1&&<button className="text-link" onClick={()=>setActiveCategory(categories[categories.indexOf(activeCategory)+1])}>Next category <ArrowRight size={14}/></button>}</div></section>;
}

function PracticePage({onPracticeComplete,quiz,quizIndex,quizChoice,setQuizChoice,checked,answers,finished,mode,onStart,onExit,onCheck,onNext,onRetry,mistakes,onActivity}:{onPracticeComplete:(completion:PracticeCompletion)=>void;quiz:QuizQuestion[]|null;quizIndex:number;quizChoice:number|null;setQuizChoice:(v:number)=>void;checked:boolean;answers:number[];finished:boolean;mode:string;onStart:(mode?:string)=>void;onExit:()=>void;onCheck:()=>void;onNext:()=>void;onRetry:()=>void;mistakes:AppState['mistakes'];onActivity:(n?:number)=>void}) {
  if (!quiz) return <div className="page-stack"><DailyPracticePanel onActivity={onActivity} /><UnlimitedPractice onComplete={onPracticeComplete} /> <div className="practice-intro glass-card"><div><span className="section-label">PRACTICE ARENA</span><h2>Make knowledge<br/><em>second nature.</em></h2><p>Choose a focused session or mix vocabulary and grammar together. Every answer comes with an explanation.</p></div><div className="practice-art"><div className="practice-orb"><Brain size={52}/></div><span>Think</span><span>Choose</span><span>Learn</span></div></div><div className="practice-modes"><button className="mode-card glass-card" onClick={()=>onStart('Mixed practice')}><span className="mode-icon purple"><Layers3 size={21}/></span><b>Mixed practice</b><p>A little of everything: words, grammar, and sentence skills.</p><small>10 questions · all topics</small><span className="mode-arrow"><ArrowUpRight size={17}/></span></button><button className="mode-card glass-card" onClick={()=>onStart('Vocabulary')}><span className="mode-icon mint"><BookOpen size={21}/></span><b>Vocabulary test</b><p>Meanings, synonyms, antonyms, and correct word usage.</p><small>Focused word practice</small><span className="mode-arrow"><ArrowUpRight size={17}/></span></button><button className="mode-card glass-card" onClick={()=>onStart('Grammar')}><span className="mode-icon amber"><GraduationCap size={21}/></span><b>Grammar test</b><p>Sentence structure, tenses, articles, and prepositions.</p><small>Focused grammar practice</small><span className="mode-arrow"><ArrowUpRight size={17}/></span></button></div><div className="practice-lower"><div className="panel glass-card"><div className="panel-heading"><div><div className="section-label">LEARN FROM THE PAST</div><h3>Your mistake notebook</h3></div><span className="soft-tag">{mistakes.length} saved</span></div>{mistakes.length?<div className="mistake-notebook">{mistakes.slice(0,4).map((m,i)=><div key={`${m.questionId}-${i}`}><CircleAlert size={15}/><span><strong>{m.prompt}</strong><small>{m.explanation}</small></span></div>)}</div>:<p className="muted-paragraph">Questions you get wrong will appear here, with explanations, so you can review them later.</p>}</div><div className="panel glass-card test-tip"><div className="tip-icon"><Lightbulb size={20}/></div><h3>Try this approach</h3><p>Read each question twice, choose your answer, then pay attention to the explanation. Understanding why matters more than your score.</p></div></div></div>;
  if (finished) {
    const score = quiz.reduce((sum,q,i)=>sum+(answers[i]===q.answer?1:0),0); const pct=Math.round(score/quiz.length*100);
    return <div className="result-wrap"><div className="result-card glass-card"><div className="result-confetti">✦</div><div className="section-label">SESSION COMPLETE</div><div className="result-score"><strong>{pct}%</strong><span>{score} correct out of {quiz.length}</span></div><h2>{pct>=80?'Beautiful work!':pct>=60?'Good progress!':'Keep going — you are learning!'}</h2><p>{pct>=80?'Your understanding is coming together. Keep challenging yourself.':pct>=60?'You have a good foundation. Review the explanations and try again.':'Every attempt gives you useful feedback. Focus on the explanations, then try again.'}</p><div className="result-stats"><div><CheckCircle2Icon/><b>{score}</b><small>Correct</small></div><div><CircleAlert size={19}/><b>{quiz.length-score}</b><small>To review</small></div><div><Clock3 size={19}/><b>{quiz.length}</b><small>Questions</small></div></div><div className="result-actions"><button className="btn-primary" onClick={onRetry}>Try another round <RotateCcw size={16}/></button><button className="btn-secondary" onClick={onExit}>Back to practice</button></div></div><div className="answer-review glass-card"><h3>Review your answers</h3>{quiz.map((q,i)=><div className="answer-review-row" key={q.id}><span className={answers[i]===q.answer?'answer-good':'answer-bad'}>{answers[i]===q.answer?<Check size={14}/>:<X size={14}/>}</span><div><strong>{q.prompt}</strong><p>Your answer: {q.options[answers[i]]}</p>{answers[i]!==q.answer&&<small>Correct answer: {q.options[q.answer]}</small>}<small>{q.explanation}</small></div></div>)}</div></div>;
  }
  const current=quiz[quizIndex]; const progress=(quizIndex/quiz.length)*100;
  return <div className="quiz-wrap"><div className="quiz-topline"><button className="back-link" onClick={onExit}><ArrowLeft size={15}/> Exit session</button><span className="soft-tag">{mode}</span><span className="quiz-counter">Question {quizIndex+1} <i>/</i> {quiz.length}</span></div><div className="quiz-progress"><span style={{width:`${progress}%`}}/></div><div className="quiz-card glass-card"><div className="quiz-meta"><span className="section-label">{current.topic.toUpperCase()}</span><span><Clock3 size={14}/> Self-paced</span></div><div className="quiz-question"><span className="question-number">{String(quizIndex+1).padStart(2,'0')}</span><h2>{current.prompt}</h2><p>Choose the best answer below.</p></div><div className="quiz-options">{current.options.map((option,i)=><button key={i} className={`quiz-option ${quizChoice===i?'chosen':''} ${checked&&i===current.answer?'correct':''} ${checked&&quizChoice===i&&i!==current.answer?'incorrect':''}`} disabled={checked} onClick={()=>setQuizChoice(i)}><span className="option-letter">{String.fromCharCode(65+i)}</span><span>{option}</span>{checked&&i===current.answer&&<Check size={17}/>}{checked&&quizChoice===i&&i!==current.answer&&<X size={17}/>}</button>)}</div>{checked&&<div className={`answer-explanation ${quizChoice===current.answer?'right':'wrong'}`}><div>{quizChoice===current.answer?<CheckCircle2Icon/>:<CircleAlert size={18}/>}<strong>{quizChoice===current.answer?'That is correct!':'Not quite — learn from it.'}</strong></div><p>{current.explanation}</p></div>}<div className="quiz-bottom"><span>{quizChoice===null&&!checked?'Select one option to continue.':checked?'Answer recorded.':'Ready to check your answer?'}</span>{!checked?<button className="btn-primary" disabled={quizChoice===null} onClick={onCheck}>Check answer <ArrowRight size={16}/></button>:<button className="btn-primary" onClick={onNext}>{quizIndex+1===quiz.length?'See results':'Next question'} <ArrowRight size={16}/></button>}</div></div></div>;
}
function CheckCircle2Icon(){return <CircleCheck size={19}/>;}

function RevisionPage({words,dueCount,completed,index,flipped,setFlipped,onRate,onSaveCollection}:{words:VocabularyWord[];dueCount:number;completed:boolean;index:number;flipped:boolean;setFlipped:(v:boolean)=>void;onRate:(r:'again'|'hard'|'good'|'easy')=>void;onSaveCollection:()=>void}) {
  const word=words[index];
  return <div className="page-stack"><div className="revision-header glass-card"><div><span className="section-label">SPACED REPETITION</span><h2>Remember more.<br/><em>Revise smarter.</em></h2><p>Reviewing at the right time helps move a word from short-term memory into long-term recall.</p></div><div className="revision-stats"><div><strong>{dueCount}</strong><span>Due now</span></div><div><strong>{words.length}</strong><span>In this session</span></div></div></div>{!word?<div className="empty-state glass-card"><div className="empty-icon">{completed?<CheckCheck size={25}/>:<BookMarked size={25}/>}</div><h3>{completed?'You are all caught up!':'No words due right now'}</h3><p>{completed?'You have reviewed every word in this session. Your next review will appear when it is due.':'Save words from the vocabulary library. They will appear here when it is time to review them.'}</p><button className="btn-primary" onClick={onSaveCollection}>Explore vocabulary <ArrowRight size={16}/></button></div>:<div className="flashcard-area"><div className="flashcard-top"><div><span className="section-label">YOUR REVIEW SESSION</span><h3>Card {index+1} <span>of {words.length}</span></h3></div><span className="soft-tag"><RotateCcw size={13}/> Active recall</span></div><button className={`flashcard glass-card ${flipped?'flipped':''}`} onClick={()=>setFlipped(!flipped)}><div className="flashcard-face"><span className="flashcard-hint">{flipped?'THE MEANING':'TAP TO REVEAL'}</span>{!flipped?<><strong>{word.word}</strong><span className="phonetic">{word.phonetic}</span><small>{word.type}</small></>:<><strong className="flash-meaning">{word.meaning}</strong><span className="flashcard-detail">{word.detail || word.note || 'Review the definition and try using this word in your own sentence.'}</span>{word.examples[0] && <span className="flash-example">“{word.examples[0]}”</span>}<div className="flash-synonyms">{word.synonyms.slice(0,3).map(s=><i key={s}>{s}</i>)}</div></>}<div className="flip-indicator"><RotateCcw size={15}/> {flipped?'Tap to see word':'Tap to reveal meaning'}</div></div><div className="flashcard-decoration">Aa</div></button>{!flipped?<div className="flashcard-instruction"><Lightbulb size={16}/> Try to remember the meaning before revealing the answer.</div>:<div className="rating-area"><p>How well did you remember this word?</p><div className="rating-buttons"><button onClick={()=>onRate('again')}><span className="rating-dot red"/>Again<small>1 day</small></button><button onClick={()=>onRate('hard')}><span className="rating-dot orange"/>Hard<small>2 days</small></button><button onClick={()=>onRate('good')}><span className="rating-dot green"/>Good<small>2× interval</small></button><button onClick={()=>onRate('easy')}><span className="rating-dot blue"/>Easy<small>3× interval</small></button></div></div>}</div>}<div className="revision-footnote"><Sparkles size={15}/> Review timing is adjusted based on your self-rating. Choose honestly to make revision useful.</div></div>;
}

type ReadingLibrary = {findWord:(word:string)=>ExistingWord|null;takenIds:ReadonlySet<string>;onSaveWords:(words:VocabularyWord[])=>void;onEnrichWord:(id:string,entry:DictionaryEntry)=>void;onOpen:(word:VocabularyWord)=>void;onCollectPassage:(passage:ReadingItem)=>void};
function ReadingPage({answers,setAnswers,submitted,setSubmitted,onSpeak,onActivity,library}:{answers:Record<number,number>;setAnswers:(v:Record<number,number>)=>void;submitted:boolean;setSubmitted:(v:boolean)=>void;onSpeak:(v:string)=>void;onActivity:(n?:number)=>void;library:ReadingLibrary}) {
  const dayKey = localDayKey();
  // Today's passages: a rotating window of the library (see lib/dailyReading.ts).
  const todays = dailyReadingIds(readingLibrary.map(item=>item.id), dayNumber(dayKey))
    .map(id=>readingLibrary.find(item=>item.id===id))
    .filter((item):item is ReadingItem => item!==undefined);
  const [showAll,setShowAll] = useState(false);
  const shown = showAll ? readingLibrary : todays;
  const [selectedId,setSelectedId] = useState(todays[0]?.id ?? readingLibrary[0].id);
  const passage = readingLibrary.find(item=>item.id===selectedId) || readingLibrary[0];
  const score=passage.questions.reduce((sum,q,i)=>sum+(answers[i]===q.answer?1:0),0);
  const completedKey=`lexiflow-reading-completed-${dayKey}`;
  const [completed,setCompleted]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem(completedKey)||'[]')}catch{return []}});
  useEffect(()=>{localStorage.setItem(completedKey,JSON.stringify(completed));},[completed,completedKey]);
  const [lookup,setLookup]=useState<{word:string;context:WordContext}|null>(null);
  const [hint,setHint]=useState('');
  // Reads a single word the learner selected inside a paragraph, with the sentence it appears in.
  function lookUpSelection(container:HTMLElement){
    const selection=window.getSelection();
    if(!selection||selection.isCollapsed||selection.rangeCount===0)return;
    const range=selection.getRangeAt(0);
    const node=range.startContainer;
    const paragraph=(node.nodeType===Node.ELEMENT_NODE?node as Element:node.parentElement)?.closest('p')??null;
    const word=wordFromSelection(selection.toString());
    if(!word||!paragraph||!container.contains(paragraph)){setHint('Select one word inside the passage to look it up.');return;}
    const index=Array.from(container.querySelectorAll('p')).indexOf(paragraph);
    const text=paragraph.textContent??'';
    const before=document.createRange();
    before.selectNodeContents(paragraph);
    before.setEnd(range.startContainer,range.startOffset);
    let start=before.toString().length;
    if(text.slice(start,start+word.length).toLowerCase()!==word.toLowerCase())start=text.toLowerCase().indexOf(word.toLowerCase());
    selection.removeAllRanges();
    const sentence=start>=0?sentenceAround(text,start,word.length):passageSentence([text],word).sentence;
    setHint('');
    setLookup({word,context:{title:passage.title,sentence,location:`Paragraph ${index+1}`}});
  }
  function choose(item:ReadingItem){setSelectedId(item.id);setAnswers({});setSubmitted(false);}
  function submit(){setSubmitted(true);setCompleted(prev=>prev.includes(passage.id)?prev:[...prev,passage.id]);onActivity(6);library.onCollectPassage(passage);}
  return <div className="page-stack"><div className="reading-hero glass-card"><div><span className="section-label">READING ROOM · DAILY LIBRARY</span><h2>Read widely.<br/><em>Understand deeply.</em></h2><p>Today you have {todays.length} passages from a library of {readingLibrary.length}. Each passage has five comprehension questions.</p><div className="reading-meta"><span><BookOpen size={14}/> {todays.length} passages today</span><span><CheckCheck size={14}/> {completed.length} completed</span></div></div><div className="reading-art"><BookOpen size={56}/><span>“</span></div></div><div className="reading-library-toggle"><button className="sound-link" onClick={()=>setShowAll(value=>!value)}>{showAll?`Show today's ${DAILY_READING_COUNT} passages`:`Show all ${readingLibrary.length} passages`}</button></div><div className="reading-library-grid">{shown.map(item=>{const index=readingLibrary.findIndex(x=>x.id===item.id);return <button key={item.id} className={`reading-library-card glass-card ${selectedId===item.id?'selected':''}`} onClick={()=>choose(item)}><span className="reading-card-index">{String(index+1).padStart(2,'0')}</span><span><strong>{item.title}</strong><small>{item.level} · {item.minutes} min · 5 questions</small></span>{completed.includes(item.id)?<CheckCircle2Icon/>:<ChevronRight size={16}/>}</button>;})}</div><article className="reading-article glass-card"><div className="article-top"><span className="section-label">PASSAGE {shown.findIndex(x=>x.id===passage.id)+1} OF {shown.length}</span><button className="sound-link" onClick={()=>onSpeak(passage.paragraphs.join(' '))}><Headphones size={16}/> Listen to passage</button></div><h2>{passage.title}</h2><div className="article-byline">LEXIFLOW READING COLLECTION <i/> {passage.minutes} MIN · {passage.level.toUpperCase()}</div><p className="muted-paragraph reading-hint">{hint||'Tip: select one word in the passage to look it up with its sentence, then save it to My Words.'}</p><div className="article-content" onMouseUp={event=>lookUpSelection(event.currentTarget)} onTouchEnd={event=>{const el=event.currentTarget;window.setTimeout(()=>lookUpSelection(el),350);}}>{passage.paragraphs.map((p,i)=><p key={i}>{p}</p>)}</div><div className="reading-callout"><Lightbulb size={17}/><p><strong>Reading focus:</strong> {passage.focus}. Pay attention to the supporting detail and the meaning of unfamiliar words.</p></div><div className="reading-vocabulary"><b>WORDS TO NOTICE</b>{passage.vocabulary.map(v=><span key={v.word}><strong>{v.word}</strong> — {v.meaning} <em>({v.telugu})</em></span>)}</div><div className="comprehension"><div className="section-label">FIVE COMPREHENSION QUESTIONS</div><h3>Check your understanding</h3>{passage.questions.map((q,i)=><div className="comprehension-question" key={i}><strong>{i+1}. {q.prompt}</strong><div className="comprehension-options">{q.options.map((o,j)=><button key={j} className={`${answers[i]===j?'chosen':''} ${submitted&&j===q.answer?'correct':''} ${submitted&&answers[i]===j&&j!==q.answer?'incorrect':''}`} disabled={submitted} onClick={()=>setAnswers({...answers,[i]:j})}><span>{String.fromCharCode(65+j)}</span>{o}</button>)}</div>{submitted&&<p className="comprehension-explain">{q.explanation}</p>}</div>)}{!submitted?<button className="btn-primary" disabled={Object.keys(answers).length!==5} onClick={submit}>Check answers <ArrowRight size={15}/></button>:<div className="reading-result"><CheckCircle2Icon/> You got {score} of 5 correct. <button className="text-link" onClick={()=>{setSubmitted(false);setAnswers({});}}>Try again</button></div>}</div></article>{lookup&&<WordReviewDialog word={lookup.word} context={lookup.context} existing={library.findWord(lookup.word)} takenIds={library.takenIds} onSave={word=>{library.onSaveWords([word]);setLookup(null);}} onOpenExisting={()=>{const found=library.findWord(lookup.word);setLookup(null);if(found)library.onOpen(found.word);}} onEnrichExisting={entry=>{const found=library.findWord(lookup.word);if(found)library.onEnrichWord(found.word.id,entry);setLookup(null);}} onSpeak={onSpeak} onClose={()=>setLookup(null)}/>}</div>;
}

function writingIssueKey(issue:WritingIssue){return `${issue.ruleId}|${issue.original}|${issue.sentence}`;}
const WRITING_CONFIDENCE:Record<WritingIssue['confidence'],string>={certain:'Clear error',likely:'Probable error',possible:'Check this'};
/** Optional style items are labelled separately, so they are never mistaken for required fixes. */
const writingLabel=(issue:WritingIssue)=>issue.kind==='style'?'Optional style':WRITING_CONFIDENCE[issue.confidence];
const showWritingText=(value:string)=>value===''?'(remove)':value.trim()===''?'(space)':value;
function WritingPage({text,setText,checked,setChecked,onActivity,onOpenLesson}:{text:string;setText:(v:string)=>void;checked:boolean;setChecked:(v:boolean)=>void;onActivity:(n?:number)=>void;onOpenLesson:(id:string)=>void}) {
  const words=text.trim()?text.trim().split(/\s+/).length:0;
  const [dismissed,setDismissed]=useState<string[]>([]);
  const [notice,setNotice]=useState('');
  const [activeIndex,setActiveIndex]=useState(0);
  const [navRequest,setNavRequest]=useState(0);
  // Recomputed from the current text on every change, so results never describe older wording.
  const issues=useMemo(()=>(checked?checkWriting(text):[]),[text,checked]);
  const visible=issues.filter(issue=>!dismissed.includes(writingIssueKey(issue)));
  const styleCount=visible.filter(issue=>issue.kind==='style').length;
  const quality=useMemo(()=>(checked?assessWritingQuality(text,issues):null),[text,issues,checked]);
  // The selected issue is clamped, so it stays valid after corrections or dismissals.
  const current=visible.length?Math.min(activeIndex,visible.length-1):-1;
  const goToIssue=(index:number)=>{setActiveIndex(index);setNavRequest(n=>n+1);};
  const applyFix=(issue:WritingIssue)=>{
    const next=applyWritingIssue(text,issue);
    if(next===null){setNotice('That suggestion is out of date, so nothing was changed. The analysis below has been refreshed.');return;}
    setNotice('');
    setText(next);
    // The list shrinks after a fix, so the same position now points at the next issue.
    setNavRequest(n=>n+1);
  };
  return <div className="page-stack"><div className="writing-hero glass-card"><div><span className="section-label">WRITING STUDIO</span><h2>Put your thoughts<br/><em>into words.</em></h2><p>Write a little every day. Review clarity, grammar, and sentence structure as you go.</p></div><div className="writing-art"><NotebookPen size={54}/><span>dear<br/>future me,</span></div></div><div className="writing-workspace glass-card"><div className="writing-toolbar"><div><span className="section-label">YOUR WRITING SPACE</span><h3>Today's journal</h3></div><span className="soft-tag">{words} words</span></div><div className="writing-prompt"><Sparkles size={16}/><div><strong>Today's prompt</strong><p>Describe one thing you learned recently and explain why it matters to you.</p></div></div><HighlightedDraft text={text} setText={setText} issues={visible} activeIndex={current} navRequest={navRequest} onPickIssue={setActiveIndex} />{checked&&<WritingLegend/>}<div className="writing-bottom"><span>Write naturally. You can edit your draft at any time.</span><button className="btn-primary" disabled={!text.trim()} onClick={()=>{setActiveIndex(0);setChecked(true);onActivity(5);}}>Review my writing <Sparkles size={15}/></button></div>{checked&&<div className="writing-feedback"><div className="feedback-heading"><div><span className="section-label">LOCAL WRITING CHECK</span><h3>{visible.length?`${visible.length-styleCount} to review${styleCount?`, ${styleCount} optional style`:''}`:'A clean first pass!'}</h3></div><span className="soft-tag">Grammar, spelling, punctuation, style</span></div><p className="feedback-disclaimer">These local checks use patterns, not full language understanding. Each item shows a confidence level: “Clear error” is almost always wrong, “Probable error” depends on context, and “Check this” is only a hint. “Optional style” items are suggestions to make your writing tighter; they are never required. Nothing is changed unless you choose “Apply correction”. Read your text aloud and check that your meaning is clear.</p>{notice&&<p className="writing-notice" role="status">{notice}</p>}{quality&&<WritingQualityPanel quality={quality}/>}{visible.length>0&&<div className="writing-nav" role="group" aria-label="Move between issues"><button className="btn-secondary" disabled={current<=0} onClick={()=>goToIssue(current-1)}>Previous issue</button><span className="writing-nav-status" aria-live="polite">Issue {current+1} of {visible.length}</span><button className="btn-secondary" disabled={current>=visible.length-1} onClick={()=>goToIssue(current+1)}>Next issue</button></div>}{visible.length?visible.map((issue,index)=>{const lesson=grammarLinkForRule(issue.ruleId);const selected=index===current;return <div id={`writing-issue-${index}`} className={`writing-issue confidence-${issue.confidence}${issue.kind==='style'?' writing-style':''}${selected?' writing-issue-active':''}`} key={issue.id} aria-current={selected?'true':undefined}><CircleAlert size={16}/><div><div className="writing-issue-head"><strong>{`${index+1}. ${issue.topic}`}</strong><span className="writing-confidence">{writingLabel(issue)}</span></div><p>{issue.explanation}</p><div className="before-after"><s>{showWritingText(issue.original)}</s><ArrowRight size={13}/><b>{issue.suggestion===null?'No automatic fix':showWritingText(issue.suggestion)}</b></div><p className="writing-concept">Grammar topic: {issue.concept}</p>{issue.example&&<p className="writing-example">Example: <s>{issue.example.wrong}</s> <ArrowRight size={12}/> <b>{issue.example.right}</b></p>}<p className="writing-sentence">In your text: “{issue.sentence}”</p><div className="writing-issue-actions"><button className="text-link" onClick={()=>goToIssue(index)}>Show in text</button>{lesson&&<button className="text-link" onClick={()=>onOpenLesson(lesson.id)}>Open lesson: {lesson.title}</button>}{issue.suggestion!==null&&<button className="btn-secondary" onClick={()=>applyFix(issue)}>Apply correction</button>}<button className="text-link" onClick={()=>setDismissed(prev=>[...prev,writingIssueKey(issue)])}>Keep original</button></div></div></div>;}):<div className="writing-clean"><CheckCircle2Icon/> No basic issues detected by the local checks. Keep refining your ideas and word choices.</div>}</div>}</div><div className="writing-tips"><div><Lightbulb size={18}/><strong>One helpful habit</strong><p>After writing, check one thing at a time: first meaning, then sentence structure, then grammar and punctuation.</p></div><div><Quote size={18}/><strong>Try different formats</strong><p>Practise journal entries, short stories, emails, opinions, and descriptions to build flexible writing skills.</p></div></div></div>;
}

function ProgressPage({data,dueCount,onGo}:{data:AppState;dueCount:number;onGo:(p:Page)=>void}) {
  const allWords = [...vocabulary.map(word => data.wordOverrides.find(override => override.id === word.id) ?? word).filter(word => !data.hiddenWordIds.includes(word.id)), ...data.customWords];
  const accuracy=data.quizHistory.length?Math.round(data.quizHistory.reduce((sum,q)=>sum+q.percentage,0)/data.quizHistory.length):0;
  const periodTotal=(days:number)=>{let total=0;for(let i=0;i<days;i++){const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()-i);total+=data.activityByDate[localDayKey(date)]||0;}return total;};
  const yearTotal=()=>{const year=new Date().getFullYear();return Object.entries(data.activityByDate).reduce((sum,[key,value])=>sum+(key.startsWith(`${year}-`)?value:0),0);};
  const topics=[{name:'Vocabulary learned',count:data.learnedWords.length,total:allWords.length,color:'purple'},{name:'Grammar lessons',count:data.completedLessons.length,total:grammarLessons.length,color:'mint'},{name:'Quiz accuracy',count:accuracy,total:100,color:'amber'}];
  return <div className="page-stack"><div className="progress-hero glass-card"><div><span className="section-label">YOUR LEARNING STORY</span><h2>Progress is a<br/><em>practice of showing up.</em></h2><p>Every saved word, completed lesson, and reviewed mistake is another step forward.</p></div><div className="progress-hero-stat"><strong>{data.streak}</strong><span>day streak</span><Flame size={19}/></div></div><div className="progress-metrics"><MetricCard icon={<BookOpen size={18}/>} label="Words learned" value={data.learnedWords.length.toString()} meta={`${data.savedWords.length} saved words`} tone="violet"/><MetricCard icon={<GraduationCap size={18}/>} label="Grammar lessons" value={`${data.completedLessons.length}/${grammarLessons.length}`} meta="Lessons completed" tone="mint"/><MetricCard icon={<Target size={18}/>} label="Quiz accuracy" value={`${data.quizHistory.length?Math.round(data.quizHistory.reduce((s,q)=>s+q.percentage,0)/data.quizHistory.length):0}%`} meta={`${data.quizHistory.length} tests taken`} tone="amber"/><MetricCard icon={<RotateCcw size={18}/>} label="Due for revision" value={dueCount.toString()} meta="Words to review today" tone="rose"/></div><div className="period-strip"><div className="period-card glass-card"><span>Today</span><strong>{periodTotal(1)} XP</strong><small>Current day</small></div><div className="period-card glass-card"><span>This week</span><strong>{periodTotal(7)} XP</strong><small>Last 7 days</small></div><div className="period-card glass-card"><span>This month</span><strong>{periodTotal(30)} XP</strong><small>Last 30 days</small></div><div className="period-card glass-card"><span>This year</span><strong>{yearTotal()} XP</strong><small>{new Date().getFullYear()}</small></div></div><section className="panel glass-card activity-history-panel"><div className="panel-heading"><div><span className="section-label">RECENT ACTIVITY</span><h3>Your last 14 days</h3></div><span className="soft-tag">XP by day</span></div><div className="activity-history-grid">{Array.from({length:14},(_,i)=>{const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()-(13-i));const key=localDayKey(date);const value=data.activityByDate[key]||0;return <div className="activity-history-day" key={key} title={`${key}: ${value} XP`}><div className="activity-history-bar"><span style={{height:`${Math.max(value?8:2,Math.min(100,value/Math.max(10,...Object.values(data.activityByDate))*100))}%`}}/></div><small>{date.toLocaleDateString('en',{day:'numeric'})}</small><b>{value}</b></div>})}</div></section><div className="progress-columns"><div className="panel glass-card"><div className="panel-heading"><div><div className="section-label">SKILL BREAKDOWN</div><h3>Your learning areas</h3></div></div><div className="skill-list">{topics.map(t=><div className="skill-item" key={t.name}><div><span>{t.name}</span><b>{t.count} / {t.total}</b></div><div className="progress-track"><span className={t.color} style={{width:`${Math.min(100,t.count/Math.max(1,t.total)*100)}%`}}/></div></div>)}</div><div className="progress-note"><Activity size={16}/><p>Keep learning and this page will turn your activity into a clearer picture of your strengths.</p></div></div><PracticeHistory history={data.quizHistory} onPractice={() => onGo('practice')} /></div><div className="progress-next glass-card"><div><span className="section-label">YOUR NEXT STEP</span><h3>{dueCount>0?'Give your saved words a quick review.':'Build a learning rhythm you can repeat.'}</h3><p>{dueCount>0?'A short revision session can help strengthen long-term recall.':'Try one vocabulary session and one grammar lesson today.'}</p></div><button className="btn-primary" onClick={()=>onGo(dueCount>0?'revision':'vocabulary')}>{dueCount>0?'Review words':'Explore lessons'} <ArrowRight size={16}/></button></div></div>;
}

function SettingsPage({data,update,notify,installPrompt,setInstallPrompt,canPersist}:{data:AppState;update:(p:Partial<AppState>)=>void;notify:(s:string)=>void;installPrompt:any;setInstallPrompt:(v:any)=>void;canPersist:boolean}) {
  const [recoveryKeys] = useState<string[]>(() => listRecoveryKeys());
  function downloadRecovery(key:string){const text=localStorage.getItem(key);if(text===null){notify('That recovery copy is no longer available.');return;}const blob=new Blob([text],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`lexiflow-recovery-${key.slice(RECOVERY_PREFIX.length)}.json`;a.click();URL.revokeObjectURL(url);notify('Recovery copy downloaded');}
  function resetLocalData(){
    if(!window.confirm('Permanently delete ALL LexiFlow learning data stored on this device? This removes your saved and learned words, custom vocabulary, progress, quiz history, daily and reading records, and any recovery copies. It cannot be undone. Export a backup first if you need one.'))return;
    const result=clearLocalData();
    if(!result.ok){notify(`Reset did not finish: ${result.failed.length} item(s) could not be removed, so some data may remain. Export a backup and try again.`);return;}
    window.location.reload();
  }
  const [name,setName]=useState(data.displayName); const [goal,setGoal]=useState(data.dailyGoal); const [level,setLevel]=useState(data.level);
  async function exportData(){
    // The Bookshelf data lives in IndexedDB, so it is read separately and added as an optional section.
    let shelf: BookshelfBackup | null = null;
    try {
      shelf = await (await getBookshelfRepository()).exportBookshelfBackup();
    } catch {
      shelf = null;
    }
    // Unlimited Practice and Daily Practice keep their history outside AppState, so it is exported as its own section.
    const payload = { ...data, practice: { unlimited: loadPracticeStore(), daily: loadDailyHistory() }, ...(shelf === null ? {} : { bookshelf: shelf }) };
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='lexiflow-learning-data.json';a.click();URL.revokeObjectURL(url);
    notify(shelf === null ? 'Your learning data was exported, but the Bookshelf could not be read, so its books, notes, and progress were not included.' : 'Your learning data was exported');
  }
  /** Applies a validated backup. The Bookshelf part is written first, in one transaction, so a failure leaves the learning data unchanged. */
  async function applyRestore(plan: Extract<RestorePlan, { ok: true }>){
    let shelfNote='';
    if(plan.bookshelf){
      try{
        const s=await (await getBookshelfRepository()).restoreBookshelfBackup(plan.bookshelf);
        const skipped=s.skippedNoBook?`, ${s.skippedNoBook} for books not on this device`:'';
        shelfNote=` Reading records: ${s.added} added, ${s.alreadyHere} already here${skipped}.`;
      }catch(error){
        notify(isBookshelfError(error)?error.message:'Restore failed: the Bookshelf records could not be restored. Nothing was changed.');
        return;
      }
    }
    const saved=saveAppState(plan.state);
    if(!saved.ok){notify((saved.reason==='quota'?'Restore failed: browser storage is full. Nothing was changed.':'Restore failed: browser storage could not save the backup. Nothing was changed.')+(plan.bookshelf?' Reading records from the backup that were added are kept, because they replace nothing.':''));return;}
    update(plan.state);
    let practiceNote='';
    if(plan.practice){
      const unlimitedOk=plan.practice.unlimited===null||savePracticeStore(plan.practice.unlimited);
      const dailyOk=plan.practice.daily===null||saveDailyHistory(plan.practice.daily);
      if(!unlimitedOk||!dailyOk) practiceNote=' Some practice history could not be saved because browser storage is full or unavailable.';
      else practiceNote=' Practice history restored.';
    }
    const ignored=plan.ignoredFields.length?` ${plan.ignoredFields.length} unrecognised field${plan.ignoredFields.length===1?' was':'s were'} ignored.`:'';
    notify(`Backup restored: ${plan.summary.savedWords} saved, ${plan.summary.learnedWords} learned, ${plan.summary.customWords} custom words.${shelfNote}${practiceNote}${ignored}`);
  }
  function importData(file?:File){
    if(!file)return;
    const reader=new FileReader();
    reader.onerror=()=>notify('The backup file could not be read. Nothing was changed.');
    reader.onload=()=>{
      const plan=planRestore(String(reader.result),data,new Set(vocabulary.map(word=>word.id)));
      if(!plan.ok){notify(plan.error);return;}
      if(!window.confirm(restoreConfirmation(data,plan.summary,plan.bookshelf,plan.practice))){notify('Restore cancelled. Your current data was not changed.');return;}
      if(!canPersist){notify('Restore blocked: your existing saved data is protected because it could not be copied first. Nothing was changed.');return;}
      void applyRestore(plan);
    };
    reader.readAsText(file);
  }
  return <div className="settings-layout"><div className="settings-main"><section className="settings-card glass-card"><div className="settings-heading"><div className="settings-icon"><Settings size={19}/></div><div><h3>Learning profile</h3><p>Make your learning space feel like yours.</p></div></div><label className="field-label">Display name<input value={name} onChange={e=>setName(e.target.value)} placeholder="Your name"/></label><label className="field-label">Current English level<select value={level} onChange={e=>setLevel(e.target.value)}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label><button className="btn-primary" onClick={()=>{update({displayName:name.trim()||'Learner',level});notify('Profile updated');}}>Save profile <Check size={15}/></button></section><section className="settings-card glass-card"><div className="settings-heading"><div className="settings-icon mint"><Target size={19}/></div><div><h3>Daily learning goal</h3><p>Choose a realistic target you can maintain.</p></div></div><div className="goal-options">{[10,20,30,45].map(n=><button className={goal===n?'selected':''} key={n} onClick={()=>setGoal(n)}>{n}<small>XP / day</small></button>)}</div><button className="btn-secondary" onClick={()=>{update({dailyGoal:goal,dailyCompleted:Math.min(data.dailyCompleted,goal)});notify('Daily goal updated');}}>Update daily goal</button></section><section className="settings-card glass-card"><div className="settings-heading"><div className="settings-icon amber"><Sun size={19}/></div><div><h3>Appearance</h3><p>Choose the atmosphere that feels right.</p></div></div><div className="theme-options"><button className={data.theme==='dark'?'selected':''} onClick={()=>update({theme:'dark'})}><Moon size={18}/> Dark glass</button><button className={data.theme==='light'?'selected':''} onClick={()=>update({theme:'light'})}><Sun size={18}/> Light glass</button></div></section></div><div className="settings-side"><section className="settings-card glass-card"><div className="settings-heading"><div className="settings-icon"><Download size={19}/></div><div><h3>Your learning data</h3><p>Keep a backup of your words and progress.</p></div></div><button className="settings-action" onClick={exportData}><Download size={16}/> Export data <ArrowRight size={14}/></button>{recoveryKeys.length>0&&<div className="settings-warning"><CircleAlert size={15}/><div>Recovery copies of damaged saved data are kept on this device.{recoveryKeys.map(key=><button key={key} className="settings-action" onClick={()=>downloadRecovery(key)}><Download size={16}/> Download recovery copy <ArrowRight size={14}/></button>)}</div></div>}<label className="settings-action upload-action"><Upload size={16}/> Import backup <ArrowRight size={14}/><input type="file" accept="application/json,.json" onChange={e=>{importData(e.target.files?.[0]);e.target.value='';}}/></label><div className="settings-warning"><CircleAlert size={15}/> Your data is stored in this browser on this device. Export a backup before clearing browser data.</div></section><section className="settings-card glass-card"><div className="settings-heading"><div className="settings-icon mint"><Download size={19}/></div><div><h3>Install LexiFlow</h3><p>Keep your learning companion on your home screen.</p></div></div>{installPrompt?<button className="btn-primary" onClick={async()=>{await installPrompt.prompt();setInstallPrompt(null);}}>Install app <ArrowDownRight size={15}/></button>:<p className="muted-paragraph">On supported browsers, use the browser menu and choose “Install app” or “Add to Home Screen”.</p>}</section><section className="settings-card glass-card danger-card"><div className="settings-heading"><div className="settings-icon rose"><Trash2 size={19}/></div><div><h3>Reset progress</h3><p>Start over with a fresh learning space.</p></div></div><button className="danger-button" onClick={resetLocalData}>Reset all local data</button></section></div></div>;
}

export default App;
