import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Medal, User as UserIcon } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { LeaderboardEntry, OperationType, Quiz } from '../types';
import { emitFirestoreStatus, handleFirestoreError } from '../utils/errors';

interface LeaderboardProps {
  quizzes: Quiz[];
}

export function Leaderboard({ quizzes }: LeaderboardProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedQuizId, setSelectedQuizId] = useState<string>('all');

  useEffect(() => {
    setLoading(true);
    const baseQuery =
      selectedQuizId === 'all'
        ? query(
            collection(db, 'scores'),
            orderBy('score', 'desc'),
            orderBy('createdAt', 'asc'),
            orderBy('timeTaken', 'asc'),
            limit(10)
          )
        : query(
            collection(db, 'scores'),
            where('quizId', '==', selectedQuizId),
            orderBy('score', 'desc'),
            orderBy('createdAt', 'asc'),
            orderBy('timeTaken', 'asc'),
            limit(10)
          );

    const unsubscribe = onSnapshot(
      baseQuery,
      (snapshot) => {
        const newEntries = snapshot.docs.map((snapshotDoc) => ({
          id: snapshotDoc.id,
          ...snapshotDoc.data(),
        })) as LeaderboardEntry[];
        setEntries(newEntries);
        setLoading(false);
        emitFirestoreStatus(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'scores');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [selectedQuizId]);

  return (
    <section className="space-y-8">
      <div className="space-y-5 border-b border-slate-200 pb-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900">
              Global Leaderboard
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Top 10 performers ranked by score and completion speed.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
            {entries.length} recorded {entries.length === 1 ? 'result' : 'results'}
          </span>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
          <button
            type="button"
            onClick={() => setSelectedQuizId('all')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors border cursor-pointer ${
              selectedQuizId === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            All Quizzes
          </button>
          {quizzes.map((quiz) => (
            <button
              key={quiz.id}
              type="button"
              onClick={() => setSelectedQuizId(quiz.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors border cursor-pointer ${
                selectedQuizId === quiz.id
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {quiz.title.split(':')[0]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="animate-pulse space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 bg-slate-200/70 rounded-xl" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="text-center py-16 px-6 bg-white rounded-2xl border border-dashed border-slate-300 space-y-2">
          <Medal className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-slate-700 font-medium text-sm">No records yet</p>
          <p className="text-slate-500 text-xs">Complete a quiz to claim the top spot.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {entries.map((entry, idx) => (
            <motion.div
              key={entry.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.03, duration: 0.16 }}
              className="px-4 sm:px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <span
                  className={`w-7 text-center font-mono text-sm tabular-nums shrink-0 ${
                    idx === 0
                      ? 'text-amber-600 font-semibold'
                      : idx === 1
                        ? 'text-slate-600 font-semibold'
                        : idx === 2
                          ? 'text-amber-800 font-semibold'
                          : 'text-slate-400'
                  }`}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>

                <div className="flex items-center gap-3 min-w-0">
                  {entry.photoURL ? (
                    <img
                      src={entry.photoURL}
                      alt={entry.displayName}
                      className="w-9 h-9 rounded-full border border-slate-200 object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700 shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 leading-tight truncate">
                      {entry.displayName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{entry.quizTitle}</p>
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <p className="font-mono text-base font-semibold text-emerald-700 leading-none tabular-nums">
                  {entry.score}/{entry.totalQuestions}
                </p>
                <p className="font-mono text-[11px] text-slate-400 mt-1 tabular-nums">
                  {Math.floor(entry.timeTaken / 60)}m {String(entry.timeTaken % 60).padStart(2, '0')}
                  s
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </section>
  );
}
