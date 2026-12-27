/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Filter,
  Home,
  Info,
  Key,
  Layout,
  Lock,
  LogIn,
  LogOut,
  Medal,
  RefreshCcw,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  User as UserIcon,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import heroQuizHomeImg from './assets/images/hero_quiz_home_1798155113997.jpg';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  testConnection,
} from './firebase';
import { LIMITS, PRIMARY_ADMIN_EMAIL, PRIMARY_ADMIN_UID } from './constants';
import {
  AppView,
  Category,
  ConfirmState,
  GlobalSettings,
  OperationType,
  PrintPayload,
  Quiz,
  ToastState,
  UserAnswer,
  UserProfile,
} from './types';
import { emitFirestoreStatus, handleFirestoreError, isOfflineOrConnectionError } from './utils/errors';
import {
  calculateQuizScore,
  formatDurationLabel,
  formatTime,
  isAnswerCorrect,
} from './utils/quiz';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmModal, Toast } from './components/UiFeedback';
import { Leaderboard } from './components/Leaderboard';
import { ProfileModal } from './components/ProfileModal';
import { PrintView } from './components/PrintView';
import { AdminDashboard } from './components/AdminDashboard';

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'home';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'leaderboard' || param === 'admin') return param;
  return 'home';
}

function QuizApp() {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [view, setViewState] = useState<AppView>(readInitialView);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [quizSearch, setQuizSearch] = useState<string>('');
  const [heroImageError, setHeroImageError] = useState<boolean>(false);
  const [customQuizzes, setCustomQuizzes] = useState<Quiz[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>({
    allowAccountCreation: true,
    allowQuizAccess: true,
  });

  // Active quiz state
  const [currentQuiz, setCurrentQuiz] = useState<Quiz | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<UserAnswer[]>([]);
  const [score, setScore] = useState(0);
  const [showResult, setShowResult] = useState(false);
  const [timeTaken, setTimeTaken] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [isTimeUp, setIsTimeUp] = useState(false);
  const deadlineMsRef = useRef<number | null>(null);
  const hasFinishedRef = useRef(false);

  // Modals & UI feedback
  const [showShareCopied, setShowShareCopied] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [authModalError, setAuthModalError] = useState('');
  const [isSubmittingGuest, setIsSubmittingGuest] = useState(false);
  const [promptAccessCodeQuiz, setPromptAccessCodeQuiz] = useState<Quiz | null>(null);
  const [userEnteredCode, setUserEnteredCode] = useState('');
  const [accessCodeErrorMsg, setAccessCodeErrorMsg] = useState('');
  const [printPayload, setPrintPayload] = useState<PrintPayload | null>(null);

  // Connectivity tracking
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isFirestoreReachable, setIsFirestoreReachable] = useState(true);

  const [confirmState, setConfirmState] = useState<ConfirmState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const [toast, setToast] = useState<ToastState | null>(null);

  const showConfirm = useCallback((options: Omit<ConfirmState, 'isOpen'>) => {
    setConfirmState({ ...options, isOpen: true });
  }, []);

  const showToast = useCallback((message: string, type: ToastState['type'] = 'info') => {
    setToast({ message, type });
  }, []);

  const setView = useCallback((nextView: AppView) => {
    setViewState(nextView);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextView === 'home') url.searchParams.delete('view');
      else url.searchParams.set('view', nextView);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  // Derive admin status strictly from verified Firebase Auth identity or Firestore-enforced role
  const isAdmin = Boolean(
    user &&
      ((user.email === PRIMARY_ADMIN_EMAIL && user.emailVerified) ||
        user.uid === PRIMARY_ADMIN_UID ||
        userProfile?.role === 'admin')
  );

  const isDeactivated = userProfile?.status === 'deactivated';

  // Keep admin view inaccessible to non-admins once auth settles
  useEffect(() => {
    if (authReady && view === 'admin' && !isAdmin) {
      setView('home');
    }
  }, [authReady, view, isAdmin, setView]);

  // Single startup connectivity check & browser online/offline listeners
  useEffect(() => {
    void testConnection();

    const handleOnline = () => {
      setIsOnline(true);
      setIsFirestoreReachable(true);
    };
    const handleOffline = () => setIsOnline(false);
    const handleFirestoreStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ online?: boolean }>).detail;
      if (detail && typeof detail.online === 'boolean') {
        setIsFirestoreReachable(detail.online);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('firestore-connection-status', handleFirestoreStatus);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('firestore-connection-status', handleFirestoreStatus);
    };
  }, []);

  // Safe declarative printing lifecycle
  const handlePrint = useCallback((payload: PrintPayload) => {
    setPrintPayload(payload);
  }, []);

  useEffect(() => {
    if (!printPayload) return;
    const onAfterPrint = () => setPrintPayload(null);
    window.addEventListener('afterprint', onAfterPrint);
    const timer = window.setTimeout(() => {
      window.print();
    }, 100);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, [printPayload]);

  // Escape key closes open modals
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (promptAccessCodeQuiz) setPromptAccessCodeQuiz(null);
        else if (showAuthModal) setShowAuthModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [promptAccessCodeQuiz, showAuthModal]);

  // Live bounded subscriptions for quizzes, categories, and global settings (wait for authReady)
  useEffect(() => {
    if (!authReady) return;
    const quizzesQuery = query(
      collection(db, 'quizzes'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      quizzesQuery,
      (snapshot) => {
        const fetched = snapshot.docs.map((docSnap) => ({
          ...(docSnap.data() as Quiz),
          id: docSnap.id,
        }));
        setCustomQuizzes(fetched);
        emitFirestoreStatus(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'quizzes');
      }
    );
    return () => unsubscribe();
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    const categoriesQuery = query(
      collection(db, 'categories'),
      orderBy('name', 'asc'),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      categoriesQuery,
      (snapshot) => {
        const fetched = snapshot.docs.map((docSnap) => ({
          ...(docSnap.data() as Category),
          id: docSnap.id,
        }));
        setCategories(fetched);
        emitFirestoreStatus(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'categories');
      }
    );
    return () => unsubscribe();
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'global'),
      (snapshot) => {
        if (snapshot.exists()) {
          setGlobalSettings(snapshot.data() as GlobalSettings);
        }
        emitFirestoreStatus(true);
      },
      (error) => {
        if (!isOfflineOrConnectionError(error)) {
          console.warn('Settings fetch error:', error);
        }
      }
    );
    return () => unsubscribe();
  }, [authReady]);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        try {
          const userSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
          if (userSnap.exists()) {
            setUserProfile({ ...(userSnap.data() as UserProfile), id: userSnap.id });
          } else {
            setUserProfile(null);
          }
        } catch (error) {
          if (!isOfflineOrConnectionError(error)) {
            handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
          }
        }
      } else {
        setUser(null);
        setUserProfile(null);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const resetQuiz = useCallback(() => {
    setCurrentQuiz(null);
    setCurrentQuestionIndex(0);
    setAnswers([]);
    setScore(0);
    setShowResult(false);
    setIsTimeUp(false);
    setTimeLeft(0);
    deadlineMsRef.current = null;
    hasFinishedRef.current = false;
    setView('home');
  }, [setView]);

  // If admin deactivates a quiz mid-session, stop the student session cleanly
  useEffect(() => {
    if (currentQuiz && !isAdmin && !showResult) {
      const updated = customQuizzes.find((q) => q.id === currentQuiz.id);
      if (updated && updated.isActive === false) {
        resetQuiz();
        showToast('This quiz has been deactivated by the administrator.', 'info');
      }
    }
  }, [customQuizzes, currentQuiz, isAdmin, showResult, resetQuiz, showToast]);

  const handleFinishQuiz = useCallback(
    async (timeUp = false) => {
      if (!currentQuiz || hasFinishedRef.current) return;
      hasFinishedRef.current = true;

      const finalScore = calculateQuizScore(currentQuiz.questions, answers);
      const totalQuestions = currentQuiz.questions.length;
      const elapsedSeconds =
        deadlineMsRef.current !== null
          ? Math.min(
              currentQuiz.timeLimit,
              Math.max(
                0,
                currentQuiz.timeLimit - Math.max(0, Math.round((deadlineMsRef.current - Date.now()) / 1000))
              )
            )
          : Math.max(0, currentQuiz.timeLimit - timeLeft);

      deadlineMsRef.current = null;
      setScore(finalScore);
      setTimeTaken(elapsedSeconds);
      setIsTimeUp(timeUp);
      setShowResult(true);

      if (user && userProfile && userProfile.status !== 'deactivated') {
        try {
          const scoreRef = doc(collection(db, 'scores'));
          const reviewRef = doc(db, 'scores', scoreRef.id, 'review', 'data');
          const batch = writeBatch(db);

          batch.set(scoreRef, {
            uid: user.uid,
            displayName: userProfile.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
            photoURL: (userProfile.photoURL || '').slice(0, LIMITS.PHOTO_URL_MAX),
            quizId: currentQuiz.id,
            quizTitle: currentQuiz.title.slice(0, LIMITS.QUIZ_TITLE_MAX),
            category: (currentQuiz.category || 'Uncategorized').slice(0, LIMITS.CATEGORY_NAME_MAX),
            score: finalScore,
            totalQuestions,
            accuracy: totalQuestions > 0 ? (finalScore / totalQuestions) * 100 : 0,
            timeTaken: elapsedSeconds,
            createdAt: serverTimestamp(),
          });

          batch.set(reviewRef, {
            uid: user.uid,
            quizId: currentQuiz.id,
            userAnswers: answers,
            questions: currentQuiz.questions,
            createdAt: serverTimestamp(),
          });

          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'scores');
          showToast('Score could not be synced right now.', 'error');
        }
      }
    },
    [currentQuiz, answers, timeLeft, user, userProfile, showToast]
  );

  // Drift-free timer synced to wall clock deadline
  useEffect(() => {
    if (!currentQuiz || showResult || deadlineMsRef.current === null) return;

    const tick = () => {
      if (deadlineMsRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((deadlineMsRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        void handleFinishQuiz(true);
      }
    };

    tick();
    const interval = window.setInterval(tick, 500);
    return () => window.clearInterval(interval);
  }, [currentQuiz, showResult, handleFinishQuiz]);

  const beginQuizSession = useCallback(
    (quiz: Quiz) => {
      hasFinishedRef.current = false;
      deadlineMsRef.current = Date.now() + quiz.timeLimit * 1000;
      setCurrentQuiz(quiz);
      setCurrentQuestionIndex(0);
      setAnswers(new Array<UserAnswer>(quiz.questions.length).fill(null));
      setScore(0);
      setShowResult(false);
      setTimeLeft(quiz.timeLimit);
      setIsTimeUp(false);
      setView('home');
    },
    [setView]
  );

  const handleStartQuiz = useCallback(
    (quiz: Quiz) => {
      if (quiz.isActive === false && !isAdmin) {
        showToast('This quiz is currently inactive.', 'info');
        return;
      }
      if (!user || !userProfile) {
        setAuthModalError('');
        setShowAuthModal(true);
        return;
      }
      if (isDeactivated) {
        showToast('Your account is deactivated. Contact an administrator.', 'error');
        return;
      }

      const categoryObj = categories.find((c) => c.name === quiz.category);
      const requiresCode = Boolean(categoryObj?.requiresAccessCode && quiz.accessCode);
      if (requiresCode && !isAdmin) {
        setPromptAccessCodeQuiz(quiz);
        setUserEnteredCode('');
        setAccessCodeErrorMsg('');
        return;
      }

      beginQuizSession(quiz);
    },
    [isAdmin, user, userProfile, isDeactivated, categories, showToast, beginQuizSession]
  );

  const handleVerifyAccessCode = () => {
    if (!promptAccessCodeQuiz) return;
    const expected = (promptAccessCodeQuiz.accessCode || '').trim().toLowerCase();
    const entered = userEnteredCode.trim().toLowerCase();
    if (expected && entered === expected) {
      const targetQuiz = promptAccessCodeQuiz;
      setPromptAccessCodeQuiz(null);
      beginQuizSession(targetQuiz);
      showToast('Access code accepted. Good luck!', 'success');
    } else {
      setAccessCodeErrorMsg('Incorrect access code. Please try again.');
    }
  };

  // Honor deep-link ?quiz=<id> once quizzes and auth are ready
  const handledDeepLinkRef = useRef(false);
  useEffect(() => {
    if (!authReady || customQuizzes.length === 0 || handledDeepLinkRef.current) return;
    const quizParam = new URLSearchParams(window.location.search).get('quiz');
    if (!quizParam) return;
    const matched = customQuizzes.find((q) => q.id === quizParam);
    if (matched) {
      handledDeepLinkRef.current = true;
      handleStartQuiz(matched);
    }
  }, [authReady, customQuizzes, handleStartQuiz]);

  const handleGuestJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = guestName.trim();
    if (!trimmedName || trimmedName.length > LIMITS.DISPLAY_NAME_MAX) {
      setAuthModalError(`Please enter a name (1–${LIMITS.DISPLAY_NAME_MAX} characters).`);
      return;
    }
    if (!globalSettings.allowAccountCreation && !user) {
      setAuthModalError('New sign-ups are currently disabled by the administrator.');
      return;
    }

    setIsSubmittingGuest(true);
    setAuthModalError('');
    try {
      const credential = await signInAnonymously(auth);
      const userRef = doc(db, 'users', credential.user.uid);
      const existingSnap = await getDoc(userRef);

      if (!existingSnap.exists()) {
        const profile: UserProfile = {
          uid: credential.user.uid,
          displayName: trimmedName,
          role: 'user',
          status: 'active',
        };
        await setDoc(userRef, {
          ...profile,
          createdAt: serverTimestamp(),
        });
        setUserProfile(profile);
      } else {
        const existingData = existingSnap.data() as UserProfile;
        if (existingData.status === 'deactivated') {
          setUserProfile(existingData);
          setShowAuthModal(false);
          showToast('Your account has been deactivated by an administrator.', 'error');
          return;
        }
        await updateDoc(userRef, {
          displayName: trimmedName,
          updatedAt: serverTimestamp(),
        });
        setUserProfile({ ...existingData, displayName: trimmedName });
      }

      setShowAuthModal(false);
      setGuestName('');
      showToast(`Welcome, ${trimmedName}!`, 'success');
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAuthModalError(
          'Guest sign-in is disabled in Firebase Console. Please continue with Google instead.'
        );
      } else {
        setAuthModalError('Unable to join as guest right now. Please try Google sign-in.');
      }
    } finally {
      setIsSubmittingGuest(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthModalError('');
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const userRef = doc(db, 'users', result.user.uid);
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        if (!globalSettings.allowAccountCreation && result.user.email !== PRIMARY_ADMIN_EMAIL) {
          await signOut(auth);
          showToast('Account creation is currently disabled by the administrator.', 'error');
          return;
        }
        const profile: UserProfile = {
          uid: result.user.uid,
          displayName: (result.user.displayName || 'Student').slice(0, LIMITS.DISPLAY_NAME_MAX),
          photoURL: (result.user.photoURL || '').slice(0, LIMITS.PHOTO_URL_MAX),
          role: 'user',
          status: 'active',
        };
        await setDoc(userRef, {
          ...profile,
          createdAt: serverTimestamp(),
        });
        setUserProfile(profile);
      } else {
        const existingData = userSnap.data() as UserProfile;
        if (existingData.status !== 'deactivated') {
          const updatedFields = {
            displayName: (result.user.displayName || existingData.displayName || 'Student').slice(
              0,
              LIMITS.DISPLAY_NAME_MAX
            ),
            photoURL: (result.user.photoURL || existingData.photoURL || '').slice(
              0,
              LIMITS.PHOTO_URL_MAX
            ),
          };
          await updateDoc(userRef, { ...updatedFields, updatedAt: serverTimestamp() });
          setUserProfile({ ...existingData, ...updatedFields });
        } else {
          setUserProfile(existingData);
          showToast('Your account is deactivated. Contact an administrator.', 'error');
        }
      }
      setShowAuthModal(false);
      showToast('Signed in successfully.', 'success');
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code !== 'auth/popup-closed-by-user') {
        showToast('Google sign-in failed. Please try again.', 'error');
      }
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      resetQuiz();
    } catch {
      showToast('Failed to sign out.', 'error');
    }
  };

  const copyText = (text: string, successMsg: string) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg, 'success'))
        .catch(() => showToast('Could not copy to clipboard.', 'error'));
    } else {
      showToast('Clipboard access is not available in this browser.', 'error');
    }
  };

  const handleShareApp = () => {
    const shareUrl = window.location.origin;
    copyText(shareUrl, 'App link copied to clipboard!');
    setShowShareCopied(true);
    window.setTimeout(() => setShowShareCopied(false), 2000);
  };

  const handleShareResult = async () => {
    if (!currentQuiz) return;
    const accuracy = Math.round((score / currentQuiz.questions.length) * 100);
    const timeString = formatTime(timeTaken);
    const shareUrl = `${window.location.origin}/?quiz=${encodeURIComponent(currentQuiz.id)}`;
    const shareText = `I scored ${score}/${currentQuiz.questions.length} (${accuracy}% accuracy) in "${currentQuiz.title}" on Uni Quiz Space in ${timeString}! Can you beat my score?`;

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Uni Quiz Space - ${currentQuiz.title}`,
          text: shareText,
          url: shareUrl,
        });
        showToast('Shared successfully!', 'success');
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        if (name !== 'AbortError') {
          copyText(`${shareText} ${shareUrl}`, 'Result summary copied to clipboard!');
        }
      }
    } else {
      copyText(`${shareText} ${shareUrl}`, 'Result summary copied to clipboard!');
    }
  };

  const handleOptionSelect = (optionIndex: number) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[currentQuestionIndex] = optionIndex;
      return next;
    });
  };

  const handleTextAnswer = (value: string) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[currentQuestionIndex] = value;
      return next;
    });
  };

  const handleNextQuestion = () => {
    if (!currentQuiz) return;
    if (currentQuestionIndex < currentQuiz.questions.length - 1) {
      setCurrentQuestionIndex((prev) => prev + 1);
    } else {
      void handleFinishQuiz(false);
    }
  };

  const visibleQuizzes = useMemo(() => {
    const queryText = quizSearch.trim().toLowerCase();
    return customQuizzes.filter((q) => {
      if (!isAdmin && q.isActive === false) return false;
      if (selectedCategory !== 'All' && q.category !== selectedCategory) return false;
      if (!queryText) return true;
      return (
        q.title.toLowerCase().includes(queryText) ||
        (q.description || '').toLowerCase().includes(queryText) ||
        (q.category || '').toLowerCase().includes(queryText)
      );
    });
  }, [customQuizzes, selectedCategory, quizSearch, isAdmin]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-7 h-7 border-[3px] border-emerald-600 border-t-transparent rounded-full"
          aria-label="Loading Uni Quiz Space"
        />
      </div>
    );
  }

  const activeQuestion = currentQuiz ? currentQuiz.questions[currentQuestionIndex] : null;
  const activeAnswer = answers[currentQuestionIndex];
  const canProceed =
    activeQuestion?.type === 'fill_in_the_blank'
      ? typeof activeAnswer === 'string' && activeAnswer.trim().length > 0
      : typeof activeAnswer === 'number';

  return (
    <>
      <PrintView payload={printPayload} />

      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-emerald-100 selection:text-emerald-900 no-print">
        <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-20">
          <div className="max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6 sm:gap-8">
            {/* Zone 1: Single-line brand wordmark */}
            <button
              type="button"
              className={`flex items-center gap-2.5 whitespace-nowrap shrink-0 ${
                currentQuiz && !showResult ? 'cursor-default' : 'cursor-pointer'
              }`}
              onClick={() => {
                if (currentQuiz && !showResult) {
                  showToast('Finish the quiz before leaving.', 'info');
                  return;
                }
                resetQuiz();
              }}
            >
              <span className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center shrink-0">
                <BookOpen className="text-white w-4 h-4" />
              </span>
              <span className="font-display font-medium tracking-tight text-xl text-slate-900 leading-none whitespace-nowrap">
                Uni Quiz Space
              </span>
            </button>

            {/* Zone 2: Clean single-line text navigation */}
            {!currentQuiz || showResult ? (
              <nav
                aria-label="Primary navigation"
                className="hidden sm:flex items-center gap-7 text-sm font-medium"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (showResult) resetQuiz();
                    else setView('home');
                  }}
                  className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !showResult && view === 'home'
                      ? 'text-slate-900'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Quizzes
                  {!showResult && view === 'home' && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showResult) resetQuiz();
                    setView('leaderboard');
                  }}
                  className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !showResult && view === 'leaderboard'
                      ? 'text-slate-900'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Leaderboard
                  {!showResult && view === 'leaderboard' && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
                  )}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      if (showResult) resetQuiz();
                      setView('admin');
                    }}
                    className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      !showResult && view === 'admin'
                        ? 'text-emerald-700'
                        : 'text-slate-500 hover:text-emerald-700'
                    }`}
                  >
                    Admin
                    {!showResult && view === 'admin' && (
                      <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-600 rounded-full" />
                    )}
                  </button>
                )}
              </nav>
            ) : (
              <span className="hidden sm:inline-block text-sm font-medium text-slate-500 truncate max-w-xs">
                {currentQuiz.title}
              </span>
            )}

            {/* Zone 3: Single primary action or active quiz telemetry */}
            <div className="flex items-center gap-2 shrink-0">
              {currentQuiz && !showResult ? (
                <div className="flex items-center gap-4 text-sm font-medium">
                  <div
                    className={`flex items-center gap-1.5 ${
                      timeLeft < 60 ? 'text-red-600 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    <Clock className="w-4 h-4 shrink-0" />
                    <span className="font-mono tabular-nums">{formatTime(timeLeft)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <Layout className="w-4 h-4 shrink-0" />
                    <span className="font-mono tabular-nums text-xs">
                      {currentQuestionIndex + 1}/{currentQuiz.questions.length}
                    </span>
                  </div>
                </div>
              ) : user && userProfile ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(true)}
                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center overflow-hidden border border-slate-200 shrink-0">
                      {userProfile.photoURL ? (
                        <img
                          src={userProfile.photoURL}
                          alt={userProfile.displayName}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <UserIcon className="w-4 h-4 text-emerald-700" />
                      )}
                    </div>
                    <span className="hidden md:inline text-sm font-medium text-slate-800 max-w-[140px] truncate">
                      {userProfile.displayName}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    title="Sign Out"
                    aria-label="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalError('');
                    setShowAuthModal(true);
                  }}
                  className="inline-flex items-center gap-2 bg-slate-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {(!isOnline || !isFirestoreReachable) && (
          <div className="bg-amber-600 text-white text-xs sm:text-sm px-6 py-2.5 text-center font-medium flex items-center justify-center gap-2 sticky top-16 z-20">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Working offline — previously loaded quizzes stay available and changes sync when you
              reconnect.
            </span>
          </div>
        )}

        {isDeactivated && (
          <div className="bg-red-600 text-white text-xs sm:text-sm px-6 py-2.5 text-center font-medium flex items-center justify-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>This account is currently deactivated. Please contact an administrator.</span>
          </div>
        )}

        <main className="max-w-5xl mx-auto px-5 sm:px-8 pt-10 pb-24 sm:pb-16">
          <AnimatePresence mode="wait">
            {!currentQuiz ? (
              <motion.div
                key="landing"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-12"
              >
                {view === 'home' ? (
                  <>
                    {/* Editorial 2-column hero */}
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                      <div className="lg:col-span-7 flex flex-col justify-center space-y-6 py-2">
                        <div className="space-y-4">
                          <h1 className="font-display text-4xl sm:text-5xl font-medium tracking-tight leading-[1.08] text-slate-900 text-balance">
                            Master any subject at{' '}
                            <span className="italic text-emerald-700">Uni Quiz Space</span>
                          </h1>
                          <p className="text-slate-600 text-base sm:text-lg max-w-xl leading-relaxed">
                            A focused learning platform to test your knowledge across topics, track
                            top performers, and review clear explanations for every question.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <a
                            href="#quizzes-directory"
                            className="inline-flex items-center gap-2 bg-emerald-600 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
                          >
                            <span>Browse Quizzes</span>
                            <ArrowRight className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            onClick={handleShareApp}
                            className="inline-flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {showShareCopied ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Share2 className="w-4 h-4 text-slate-500" />
                            )}
                            <span>{showShareCopied ? 'Link copied' : 'Share Uni Quiz Space'}</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-2">
                          <span className="tabular-nums">
                            {customQuizzes.filter((q) => isAdmin || q.isActive !== false).length}{' '}
                            available quizzes
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {categories.length} subject{categories.length === 1 ? '' : 's'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Instant scoring &amp; review</span>
                        </div>
                      </div>

                      <div className="lg:col-span-5">
                        <div className="relative h-64 sm:h-72 lg:h-full min-h-[260px] rounded-2xl overflow-hidden border border-slate-200/80 bg-slate-100">
                          {heroImageError ? (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-emerald-50/40 to-slate-200/70 p-8 text-center">
                              <div className="w-12 h-12 rounded-xl bg-emerald-600/10 flex items-center justify-center mb-3">
                                <BookOpen className="w-6 h-6 text-emerald-700" />
                              </div>
                              <p className="font-display text-lg text-slate-800">Uni Quiz Space</p>
                              <p className="text-xs text-slate-500 mt-1">
                                Focused assessment &amp; study
                              </p>
                            </div>
                          ) : (
                            <img
                              src={heroQuizHomeImg}
                              alt="Minimalist study desk with open linen notebook, brass pen, and glass prism"
                              referrerPolicy="no-referrer"
                              onError={() => setHeroImageError(true)}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Quiz directory */}
                    <section id="quizzes-directory" className="space-y-6 scroll-mt-24">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
                        <div>
                          <h2 className="font-display text-2xl font-medium tracking-tight text-slate-900">
                            Available Quizzes
                          </h2>
                          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
                            Showing {visibleQuizzes.length} quiz
                            {visibleQuizzes.length === 1 ? '' : 'zes'}
                            {selectedCategory !== 'All' ? ` in ${selectedCategory}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                          <div className="relative flex-1 sm:w-56">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="search"
                              value={quizSearch}
                              onChange={(e) => setQuizSearch(e.target.value)}
                              placeholder="Search quizzes..."
                              aria-label="Search quizzes"
                              className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 outline-none transition-colors"
                            />
                          </div>
                          <div className="relative sm:w-48">
                            <Filter className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <select
                              value={selectedCategory}
                              onChange={(e) => setSelectedCategory(e.target.value)}
                              aria-label="Filter quizzes by category"
                              className="w-full pl-10 pr-9 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-800 appearance-none focus:border-emerald-600 outline-none transition-colors cursor-pointer"
                            >
                              <option value="All">All Categories</option>
                              {categories.map((cat) => (
                                <option key={cat.id} value={cat.name}>
                                  {cat.name}
                                </option>
                              ))}
                            </select>
                            <ChevronRight className="w-4 h-4 text-slate-400 rotate-90 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {visibleQuizzes.length > 0 ? (
                          visibleQuizzes.map((quiz) => {
                            const requiresCode = Boolean(
                              categories.find((c) => c.name === quiz.category)?.requiresAccessCode &&
                                quiz.accessCode
                            );
                            const isInactive = quiz.isActive === false;
                            return (
                              <motion.button
                                key={quiz.id}
                                type="button"
                                whileHover={!isInactive || isAdmin ? { y: -2 } : {}}
                                whileTap={!isInactive || isAdmin ? { scale: 0.995 } : {}}
                                transition={{ duration: 0.16 }}
                                onClick={() => handleStartQuiz(quiz)}
                                className={`group bg-white p-6 sm:p-7 rounded-2xl border border-slate-200/80 hover:border-emerald-400/70 transition-colors text-left flex flex-col justify-between h-full cursor-pointer ${
                                  isInactive ? 'opacity-60' : ''
                                }`}
                              >
                                <div className="space-y-3">
                                  {/* Unboxed quiet metadata line */}
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                                    <span>{quiz.category || 'General'}</span>
                                    {requiresCode && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="inline-flex items-center gap-1 text-amber-700">
                                          <Lock className="w-3 h-3" />
                                          Passcode required
                                        </span>
                                      </>
                                    )}
                                    {isInactive && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="inline-flex items-center gap-1 text-red-600">
                                          <ShieldAlert className="w-3 h-3" />
                                          Inactive
                                        </span>
                                      </>
                                    )}
                                  </div>

                                  <div className="space-y-1.5">
                                    <h3 className="font-display text-xl sm:text-2xl font-medium tracking-tight text-slate-900 group-hover:text-emerald-700 transition-colors">
                                      {quiz.title}
                                    </h3>
                                    <p className="text-slate-500 text-sm leading-relaxed line-clamp-2">
                                      {quiz.description}
                                    </p>
                                  </div>
                                </div>

                                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
                                    <span>
                                      <strong className="font-semibold text-slate-800">
                                        {quiz.questions.length}
                                      </strong>{' '}
                                      question{quiz.questions.length === 1 ? '' : 's'}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatDurationLabel(quiz.timeLimit)}</span>
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 group-hover:translate-x-0.5 transition-transform whitespace-nowrap shrink-0">
                                    Start quiz
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              </motion.button>
                            );
                          })
                        ) : (
                          <div className="md:col-span-2 py-16 px-6 text-center space-y-3 bg-white rounded-2xl border border-dashed border-slate-300">
                            <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center mx-auto">
                              <Search className="text-slate-400 w-5 h-5" />
                            </div>
                            <p className="text-slate-800 font-medium">
                              No quizzes match your current filter.
                            </p>
                            <p className="text-slate-500 text-sm">
                              Try clearing your search or selecting another category.
                            </p>
                            {(quizSearch || selectedCategory !== 'All') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuizSearch('');
                                  setSelectedCategory('All');
                                }}
                                className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
                              >
                                Reset filters
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </section>
                  </>
                ) : view === 'leaderboard' ? (
                  <Leaderboard quizzes={visibleQuizzes} />
                ) : isAdmin ? (
                  <AdminDashboard
                    customQuizzes={customQuizzes}
                    categories={categories}
                    globalSettings={globalSettings}
                    showToast={showToast}
                    showConfirm={showConfirm}
                    onPrint={handlePrint}
                  />
                ) : null}
              </motion.div>
            ) : showResult ? (
              <motion.div
                key="result"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-10 space-y-10"
              >
                <div className="text-center space-y-3">
                  <div className="inline-flex items-center justify-center w-14 h-14 bg-emerald-50 border border-emerald-100 rounded-2xl">
                    <Trophy className="w-7 h-7 text-emerald-700" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900">
                      {isTimeUp ? "Time's Up" : 'Quiz Completed'}
                    </h2>
                    <p className="text-slate-500 text-sm sm:text-base">
                      {isTimeUp
                        ? 'The timer ran out. Here is your summary.'
                        : `Summary for ${currentQuiz.title}`}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-y border-slate-200 py-6">
                  <div className="text-center py-3 sm:py-0 sm:px-4">
                    <span className="text-xs font-medium text-slate-500 block mb-1">Score</span>
                    <span className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
                      {score}
                      <span className="text-xl text-slate-400">/{currentQuiz.questions.length}</span>
                    </span>
                  </div>
                  <div className="text-center py-3 sm:py-0 sm:px-4">
                    <span className="text-xs font-medium text-slate-500 block mb-1">Accuracy</span>
                    <span className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                      {Math.round((score / currentQuiz.questions.length) * 100)}%
                    </span>
                  </div>
                  <div className="text-center py-3 sm:py-0 sm:px-4">
                    <span className="text-xs font-medium text-slate-500 block mb-1">Time Taken</span>
                    <span className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
                      {formatTime(timeTaken)}
                    </span>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="font-display text-xl font-medium text-slate-900">
                    Answer Review
                  </h3>
                  <div className="divide-y divide-slate-200 border-t border-slate-200">
                    {currentQuiz.questions.map((q, idx) => {
                      const userAns = answers[idx];
                      const correct = isAnswerCorrect(q, userAns);
                      const hasAnswer =
                        userAns !== undefined && userAns !== null && String(userAns) !== '';

                      if (q.type === 'fill_in_the_blank') {
                        return (
                          <div key={`${q.id}-${idx}`} className="py-6 space-y-4">
                            <div className="flex gap-3">
                              <span className="text-slate-400 font-mono text-xs mt-1 tabular-nums shrink-0">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="space-y-3 flex-1 min-w-0">
                                <p className="text-base font-medium leading-snug text-slate-900">
                                  {q.text}
                                </p>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div
                                    className={`p-3 rounded-xl text-sm border flex items-center justify-between gap-2 ${
                                      !hasAnswer
                                        ? 'bg-slate-50 border-slate-200 text-slate-500'
                                        : correct
                                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200 font-medium'
                                          : 'bg-red-50 text-red-900 border-red-200 font-medium'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <span className="block text-[11px] font-medium opacity-75">
                                        Your Answer
                                      </span>
                                      <span className="break-words">
                                        {hasAnswer ? `"${String(userAns)}"` : 'No answer'}
                                      </span>
                                    </div>
                                    {hasAnswer &&
                                      (correct ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                      ) : (
                                        <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                                      ))}
                                  </div>
                                  <div className="p-3 rounded-xl text-sm bg-emerald-50/70 text-emerald-900 border border-emerald-200">
                                    <span className="block text-[11px] font-medium text-emerald-700">
                                      Accepted Answer(s)
                                    </span>
                                    <span className="font-semibold break-words">
                                      {q.correctAnswerText || 'N/A'}
                                    </span>
                                  </div>
                                </div>
                                {q.explanation && (
                                  <div className="flex items-start gap-2 pt-1 text-sm text-slate-600">
                                    <Info className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
                                    <p>{q.explanation}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={`${q.id}-${idx}`} className="py-6 space-y-4">
                          <div className="flex gap-3">
                            <span className="text-slate-400 font-mono text-xs mt-1 tabular-nums shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="space-y-3 flex-1 min-w-0">
                              <p className="text-base font-medium leading-snug text-slate-900">
                                {q.text}
                              </p>
                              <div className="space-y-2">
                                {q.options.map((opt, optIdx) => {
                                  const isCorrectOpt = optIdx === q.correctAnswer;
                                  const isSelected = userAns === optIdx;
                                  return (
                                    <div
                                      key={optIdx}
                                      className={`px-3.5 py-2.5 rounded-xl text-sm flex items-center justify-between gap-2 border ${
                                        isCorrectOpt
                                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200 font-medium'
                                          : isSelected
                                            ? 'bg-red-50 text-red-900 border-red-200 font-medium'
                                            : 'bg-slate-50/70 border-slate-200/70 text-slate-500'
                                      }`}
                                    >
                                      <span>{opt}</span>
                                      {isCorrectOpt && (
                                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
                                          <CheckCircle2 className="w-4 h-4" />
                                          Correct
                                        </span>
                                      )}
                                      {isSelected && !isCorrectOpt && (
                                        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 shrink-0">
                                          <XCircle className="w-4 h-4" />
                                          Your pick
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              {q.explanation && (
                                <div className="flex items-start gap-2 pt-1 text-sm text-slate-600">
                                  <Info className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
                                  <p>{q.explanation}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleShareResult()}
                    className="flex-1 bg-emerald-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    Share Result
                  </button>
                  <button
                    type="button"
                    onClick={resetQuiz}
                    className="flex-1 bg-slate-900 text-white py-3 rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCcw className="w-4 h-4" />
                    Try Another Quiz
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetQuiz();
                      setView('leaderboard');
                    }}
                    className="flex-1 bg-white border border-slate-200 text-slate-800 py-3 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Medal className="w-4 h-4 text-amber-500" />
                    Leaderboard
                  </button>
                </div>
              </motion.div>
            ) : activeQuestion ? (
              <motion.div
                key={`question-${currentQuestionIndex}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="max-w-3xl mx-auto space-y-8"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <ShieldCheck className="w-4 h-4" />
                      Active session
                    </span>
                    <span className="font-mono tabular-nums">
                      Question {currentQuestionIndex + 1} of {currentQuiz.questions.length} ·{' '}
                      {Math.round(((currentQuestionIndex + 1) / currentQuiz.questions.length) * 100)}
                      %
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full bg-emerald-600 rounded-full"
                      initial={false}
                      animate={{
                        width: `${((currentQuestionIndex + 1) / currentQuiz.questions.length) * 100}%`,
                      }}
                      transition={{ duration: 0.25 }}
                    />
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-10 space-y-8">
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-emerald-700">
                      {activeQuestion.type === 'fill_in_the_blank'
                        ? 'Fill in the blank'
                        : `Multiple choice · Question ${currentQuestionIndex + 1}`}
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-medium tracking-tight leading-snug text-slate-900">
                      {activeQuestion.text}
                    </h2>
                  </div>

                  {activeQuestion.type === 'fill_in_the_blank' ? (
                    <div className="space-y-2.5">
                      <label
                        htmlFor="fill-in-answer"
                        className="text-xs font-medium text-slate-600 block"
                      >
                        Your answer
                      </label>
                      <input
                        id="fill-in-answer"
                        type="text"
                        autoFocus
                        value={typeof activeAnswer === 'string' ? activeAnswer : ''}
                        onChange={(e) => handleTextAnswer(e.target.value)}
                        placeholder="Type your answer here..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3.5 text-base font-medium text-slate-900 focus:bg-white focus:border-emerald-600 outline-none transition-colors"
                      />
                      <p className="text-xs text-slate-500">
                        Case-insensitive and extra spaces are ignored.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3">
                      {activeQuestion.options.map((option, idx) => {
                        const isSelected = activeAnswer === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleOptionSelect(idx)}
                            className={`px-4 py-4 rounded-xl border text-left transition-colors cursor-pointer group ${
                              isSelected
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-slate-200 text-slate-800 hover:border-emerald-400 hover:bg-emerald-50/30'
                            }`}
                          >
                            <div className="flex items-center gap-3.5">
                              <span
                                className={`w-7 h-7 rounded-md flex items-center justify-center font-mono text-xs font-medium shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : 'bg-slate-100 text-slate-600 group-hover:bg-emerald-100 group-hover:text-emerald-800'
                                }`}
                              >
                                {String.fromCharCode(65 + idx)}
                              </span>
                              <span className="text-sm sm:text-base font-medium">{option}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                      disabled={currentQuestionIndex === 0}
                      className="px-5 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      disabled={!canProceed}
                      className="px-6 py-2.5 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors inline-flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {currentQuestionIndex === currentQuiz.questions.length - 1
                        ? 'Finish Quiz'
                        : 'Next Question'}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </main>

        <footer className="max-w-5xl mx-auto px-5 sm:px-8 py-8 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <p className="font-medium text-slate-700">Uni Quiz Space · Universal Learning Platform</p>
          <p>© 2026 Uni Quiz Space. All rights reserved.</p>
        </footer>

        <AnimatePresence>
          {showAuthModal && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-center justify-center p-5"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowAuthModal(false)}
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                transition={{ duration: 0.16 }}
                className="relative bg-white w-full max-w-md rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-xl space-y-6"
              >
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  aria-label="Close sign in dialog"
                  className="absolute top-5 right-5 p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="text-center space-y-2">
                  <div className="w-12 h-12 bg-emerald-50 border border-emerald-100 rounded-xl flex items-center justify-center mx-auto">
                    <BookOpen className="text-emerald-700 w-5 h-5" />
                  </div>
                  <h2 className="font-display text-2xl font-medium tracking-tight text-slate-900">
                    Welcome to Uni Quiz Space
                  </h2>
                  <p className="text-slate-500 text-sm">
                    Sign in with Google to sync your progress across devices, or continue as a
                    guest.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  className="w-full bg-slate-900 text-white py-3 rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Continue with Google
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-400 font-medium">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span>or continue as guest</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>

                <form onSubmit={handleGuestJoin} className="space-y-3">
                  <input
                    type="text"
                    maxLength={LIMITS.DISPLAY_NAME_MAX}
                    value={guestName}
                    onChange={(e) => {
                      setGuestName(e.target.value);
                      if (authModalError) setAuthModalError('');
                    }}
                    placeholder="Display name (e.g. Kwesi Mensah)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-emerald-600 focus:bg-white transition-colors text-sm text-slate-900 placeholder:text-slate-400"
                  />
                  {authModalError && (
                    <p className="text-xs text-red-600 font-medium px-1">{authModalError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={!guestName.trim() || isSubmittingGuest}
                    className="w-full bg-emerald-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-emerald-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isSubmittingGuest ? 'Joining...' : 'Continue as Guest'}
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </form>
              </motion.div>
            </div>
          )}

          {promptAccessCodeQuiz && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-center justify-center p-5"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setPromptAccessCodeQuiz(null)}
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                transition={{ duration: 0.16 }}
                className="relative bg-white w-full max-w-md rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-xl space-y-6"
              >
                <button
                  type="button"
                  onClick={() => setPromptAccessCodeQuiz(null)}
                  aria-label="Close passcode dialog"
                  className="absolute top-5 right-5 p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="text-center space-y-2">
                  <div className="w-12 h-12 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-center mx-auto">
                    <Lock className="text-amber-700 w-5 h-5" />
                  </div>
                  <h2 className="font-display text-2xl font-medium tracking-tight text-slate-900">
                    Passcode Required
                  </h2>
                  <p className="text-slate-500 text-sm">
                    Enter the access code for{' '}
                    <strong className="text-slate-800">{promptAccessCodeQuiz.title}</strong>.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleVerifyAccessCode();
                  }}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <input
                      autoFocus
                      type="text"
                      maxLength={LIMITS.ACCESS_CODE_MAX}
                      value={userEnteredCode}
                      onChange={(e) => {
                        setUserEnteredCode(e.target.value);
                        if (accessCodeErrorMsg) setAccessCodeErrorMsg('');
                      }}
                      placeholder="Enter access code..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 outline-none focus:border-amber-600 focus:bg-white transition-colors font-mono font-medium tracking-wider text-center text-base text-slate-900"
                    />
                    {accessCodeErrorMsg && (
                      <p className="text-xs text-red-600 font-medium px-1">{accessCodeErrorMsg}</p>
                    )}
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setPromptAccessCodeQuiz(null)}
                      className="flex-1 bg-slate-100 text-slate-700 py-3 rounded-lg text-sm font-medium hover:bg-slate-200 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!userEnteredCode.trim()}
                      className="flex-1 bg-amber-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      Unlock
                      <Key className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}

          {showProfileModal && userProfile && (
            <ProfileModal
              userProfile={userProfile}
              onProfileUpdated={(updates) =>
                setUserProfile((prev) => (prev ? { ...prev, ...updates } : prev))
              }
              onClose={() => setShowProfileModal(false)}
              showToast={showToast}
            />
          )}

          {confirmState.isOpen && (
            <ConfirmModal
              {...confirmState}
              onCancel={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
            />
          )}

          {toast && <Toast {...toast} onClose={() => setToast(null)} />}
        </AnimatePresence>

        {(!currentQuiz || showResult) && (
          <nav
            aria-label="Primary mobile navigation"
            className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 sm:hidden flex justify-around items-center px-4 h-14 pb-[env(safe-area-inset-bottom,0px)]"
          >
            <button
              type="button"
              onClick={() => {
                if (showResult) resetQuiz();
                else setView('home');
              }}
              className={`flex flex-col items-center justify-center w-20 h-full transition-colors gap-0.5 cursor-pointer ${
                !showResult && view === 'home'
                  ? 'text-emerald-700'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Home className="w-5 h-5" />
              <span className="text-[10px] font-medium">Quizzes</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (showResult) resetQuiz();
                setView('leaderboard');
              }}
              className={`flex flex-col items-center justify-center w-24 h-full transition-colors gap-0.5 cursor-pointer ${
                !showResult && view === 'leaderboard'
                  ? 'text-emerald-700'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Trophy className="w-5 h-5" />
              <span className="text-[10px] font-medium">Leaderboard</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (showResult) resetQuiz();
                  setView('admin');
                }}
                className={`flex flex-col items-center justify-center w-20 h-full transition-colors gap-0.5 cursor-pointer ${
                  !showResult && view === 'admin'
                    ? 'text-emerald-700'
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <Settings className="w-5 h-5" />
                <span className="text-[10px] font-medium">Admin</span>
              </button>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QuizApp />
    </ErrorBoundary>
  );
}
