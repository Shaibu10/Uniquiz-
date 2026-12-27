import { Question, UserAnswer } from '../types';

/**
 * Generates a compact, collision-resistant ID suitable for Firestore document/question IDs.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Normalizes a fill-in-the-blank answer string for forgiving comparison.
 */
export function normalizeAnswer(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Parses accepted fill-in-the-blank answers.
 * Supports `||` as explicit delimiter (so values containing commas like "1,000" or "Washington, D.C." work cleanly),
 * and falls back to comma separation while also matching the full raw string exactly.
 */
export function getAcceptedAnswers(correctAnswerText?: string): string[] {
  const raw = (correctAnswerText ?? '').trim();
  if (!raw) return [];

  if (raw.includes('||')) {
    return raw
      .split('||')
      .map(normalizeAnswer)
      .filter((item) => item.length > 0);
  }

  const normalizedFull = normalizeAnswer(raw);
  const commaParts = raw
    .split(',')
    .map(normalizeAnswer)
    .filter((item) => item.length > 0);

  return Array.from(new Set([normalizedFull, ...commaParts]));
}

/**
 * Grades a single question safely (empty fill-in answers never score as correct).
 */
export function isAnswerCorrect(question: Question, userAnswer: UserAnswer | undefined): boolean {
  if (userAnswer === undefined || userAnswer === null) return false;

  if (question.type === 'fill_in_the_blank') {
    const normalizedUser = normalizeAnswer(String(userAnswer));
    if (!normalizedUser) return false;
    const accepted = getAcceptedAnswers(question.correctAnswerText);
    return accepted.includes(normalizedUser);
  }

  return typeof userAnswer === 'number' && userAnswer === question.correctAnswer;
}

/**
 * Computes total score for a quiz attempt.
 */
export function calculateQuizScore(questions: Question[], answers: UserAnswer[]): number {
  let score = 0;
  for (let i = 0; i < questions.length; i++) {
    if (isAnswerCorrect(questions[i], answers[i])) {
      score++;
    }
  }
  return score;
}

/**
 * Formats seconds as MM:SS (or H:MM:SS for long quizzes).
 */
export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Formats a time limit cleanly in minutes/seconds.
 */
export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins} min${mins === 1 ? '' : 's'}`;
  return `${mins}m ${secs}s`;
}

/**
 * Parses a single CSV line respecting double-quoted values and escaped quotes.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parses CSV lines into validated multiple-choice Question objects.
 */
export function parseCsvQuestions(csvText: string): Question[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    throw new Error('Please paste at least one CSV line before importing.');
  }

  return lines.map((line, index) => {
    const [text, o1, o2, o3, o4, correctRaw, explanation] = parseCsvLine(line);
    if (!text || !o1 || !o2 || !o3 || !o4 || correctRaw === undefined || correctRaw === '') {
      throw new Error(
        `Line ${index + 1}: Invalid format. Use: Question,Option1,Option2,Option3,Option4,CorrectIndex(0-3),Explanation(optional)`
      );
    }

    const correctIndex = Number(correctRaw);
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      throw new Error(`Line ${index + 1}: Correct answer index must be an integer between 0 and 3.`);
    }

    return {
      id: generateId(),
      type: 'multiple_choice',
      text,
      options: [o1, o2, o3, o4],
      correctAnswer: correctIndex,
      explanation: explanation ?? '',
    };
  });
}

/**
 * Formats a Firestore timestamp-like object safely into a locale string.
 */
export function formatTimestamp(
  value: { seconds?: number; toDate?: () => Date } | string | undefined,
  includeTime = false
): string {
  if (!value) return 'N/A';
  let date: Date | null = null;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    date = Number.isNaN(parsed.getTime()) ? null : parsed;
  } else if (typeof value.toDate === 'function') {
    date = value.toDate();
  } else if (typeof value.seconds === 'number') {
    date = new Date(value.seconds * 1000);
  }
  if (!date) return 'N/A';
  return includeTime ? date.toLocaleString() : date.toLocaleDateString();
}
