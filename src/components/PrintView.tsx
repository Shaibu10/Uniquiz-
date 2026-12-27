import { PrintPayload } from '../types';
import { formatTimestamp, isAnswerCorrect } from '../utils/quiz';

interface PrintViewProps {
  payload: PrintPayload | null;
}

/**
 * Declarative React print view rendered via `@media print`.
 * Avoids `window.open` popup blockers and eliminates raw HTML injection risks completely.
 */
export function PrintView({ payload }: PrintViewProps) {
  if (!payload) return null;

  if (payload.kind === 'leaderboard') {
    return (
      <div className="print-only p-8 bg-white text-black font-sans">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="text-center border-b border-gray-200 pb-4">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700">
              Uni Quiz Space · Learning Analytics
            </p>
            <h1 className="text-2xl font-bold mt-1">Leaderboard: {payload.title}</h1>
            <p className="text-sm text-gray-500 mt-1">
              Top {payload.entries.length} Students • Generated on {new Date().toLocaleDateString()}
            </p>
          </div>

          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500">
                <th className="border border-gray-200 px-3 py-2 w-14 text-center">Rank</th>
                <th className="border border-gray-200 px-3 py-2">Student Name</th>
                <th className="border border-gray-200 px-3 py-2">Quiz</th>
                <th className="border border-gray-200 px-3 py-2 text-right">Score</th>
                <th className="border border-gray-200 px-3 py-2 text-right">Time</th>
                <th className="border border-gray-200 px-3 py-2 text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {payload.entries.map((entry, index) => (
                <tr key={entry.id}>
                  <td className="border border-gray-200 px-3 py-2 text-center font-mono">
                    #{index + 1}
                  </td>
                  <td className="border border-gray-200 px-3 py-2 font-medium">
                    {entry.displayName || 'Anonymous'}
                  </td>
                  <td className="border border-gray-200 px-3 py-2 text-gray-600">
                    {entry.quizTitle || 'Quiz'}
                  </td>
                  <td className="border border-gray-200 px-3 py-2 text-right font-bold text-emerald-700">
                    {entry.score}/{entry.totalQuestions}
                  </td>
                  <td className="border border-gray-200 px-3 py-2 text-right text-gray-600">
                    {entry.timeTaken}s
                  </td>
                  <td className="border border-gray-200 px-3 py-2 text-right text-gray-600">
                    {formatTimestamp(entry.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const { entry, questions, userAnswers } = payload;
  const hasDetailedAnswers = userAnswers.length > 0;
  const accuracy =
    entry.accuracy ?? Math.round((entry.score / (entry.totalQuestions || 1)) * 100);

  return (
    <div className="print-only p-8 bg-white text-black font-sans">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="text-center border-b-2 border-gray-200 pb-4">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700">
            Uni Quiz Space · Learning Analytics
          </p>
          <h1 className="text-2xl font-bold mt-1">Student Quiz Evaluation Report</h1>
        </div>

        {!hasDetailedAnswers && (
          <div className="border border-amber-300 bg-amber-50 text-amber-900 rounded-lg p-3 text-xs text-center">
            This attempt was recorded before detailed answer snapshots were enabled.
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 bg-gray-50 border border-gray-200 rounded-xl p-5 text-sm">
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Student Name
            </span>
            <span className="font-semibold">{entry.displayName || 'Anonymous'}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Quiz Title
            </span>
            <span className="font-semibold">{entry.quizTitle || 'Quiz'}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Category
            </span>
            <span className="font-semibold">{entry.category || 'Uncategorized'}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Score / Accuracy
            </span>
            <span className="font-bold text-emerald-700">
              {entry.score} / {entry.totalQuestions} ({Math.round(accuracy)}%)
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Time Taken
            </span>
            <span className="font-semibold">{entry.timeTaken} seconds</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Date Completed
            </span>
            <span className="font-semibold">{formatTimestamp(entry.createdAt, true)}</span>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-lg font-semibold border-b border-gray-200 pb-2">
            Assessment Breakdown
          </h2>
          {questions.length === 0 ? (
            <p className="text-sm text-red-600 font-medium">
              Question snapshot data is not available for this attempt.
            </p>
          ) : (
            questions.map((question, idx) => {
              const userAnswer = userAnswers[idx];
              const hasAnswer =
                userAnswer !== undefined && userAnswer !== null && String(userAnswer) !== '';
              const correct = isAnswerCorrect(question, userAnswer);

              if (question.type === 'fill_in_the_blank') {
                return (
                  <div
                    key={`${question.id}-${idx}`}
                    className="border border-gray-200 rounded-xl p-4 space-y-2 break-inside-avoid"
                  >
                    <h3 className="font-semibold text-sm">
                      Question {idx + 1} (Fill in): {question.text}
                    </h3>
                    <div
                      className={`p-2.5 rounded-lg border text-sm ${
                        !hasAnswer
                          ? 'border-gray-200 text-gray-600'
                          : correct
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                            : 'border-red-300 bg-red-50 text-red-900'
                      }`}
                    >
                      <strong>Student Answer:</strong>{' '}
                      {hasAnswer ? `"${String(userAnswer)}"` : 'No Answer'}{' '}
                      {hasAnswer && (
                        <span className="ml-2 text-[10px] font-bold uppercase">
                          [{correct ? 'Correct' : 'Incorrect'}]
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 text-sm">
                      <strong>Accepted Answer(s):</strong> {question.correctAnswerText || 'N/A'}
                    </div>
                    {question.explanation && (
                      <p className="text-xs text-gray-600 pt-1">
                        <strong>Explanation:</strong> {question.explanation}
                      </p>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={`${question.id}-${idx}`}
                  className="border border-gray-200 rounded-xl p-4 space-y-2 break-inside-avoid"
                >
                  <h3 className="font-semibold text-sm">
                    Question {idx + 1}: {question.text}
                  </h3>
                  <ul className="space-y-1.5">
                    {question.options.map((opt, optIdx) => {
                      const isCorrectOption = optIdx === question.correctAnswer;
                      const isSelected = hasAnswer && userAnswer === optIdx;
                      return (
                        <li
                          key={optIdx}
                          className={`px-3 py-2 rounded-lg border text-sm flex items-center justify-between ${
                            isSelected && correct
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold'
                              : isSelected && !correct
                                ? 'border-red-300 bg-red-50 text-red-900 font-medium'
                                : isCorrectOption
                                  ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900'
                                  : 'border-gray-200 text-gray-700'
                          }`}
                        >
                          <span>{opt}</span>
                          {isSelected ? (
                            <span className="text-[10px] font-bold uppercase">
                              {correct ? '[Selected • Correct]' : '[Selected • Incorrect]'}
                            </span>
                          ) : isCorrectOption ? (
                            <span className="text-[10px] font-bold uppercase">
                              (Correct Answer)
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  {question.explanation && (
                    <p className="text-xs text-gray-600 pt-1">
                      <strong>Explanation:</strong> {question.explanation}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
