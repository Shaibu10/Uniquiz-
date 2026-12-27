import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Edit,
  Eye,
  FileText,
  Filter,
  Info,
  Layout,
  Plus,
  Printer,
  RefreshCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
  UserCheck,
  UserCircle,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { LIMITS, PRIMARY_ADMIN_EMAIL, PRIMARY_ADMIN_UID } from '../constants';
import {
  Category,
  ConfirmState,
  GlobalSettings,
  LeaderboardEntry,
  OperationType,
  PrintPayload,
  Question,
  QuestionType,
  Quiz,
  ScoreReviewData,
  ToastState,
  UserAnswer,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types';
import { handleFirestoreError } from '../utils/errors';
import {
  formatDurationLabel,
  formatTimestamp,
  generateId,
  isAnswerCorrect,
  parseCsvQuestions,
} from '../utils/quiz';

interface AdminDashboardProps {
  customQuizzes: Quiz[];
  categories: Category[];
  globalSettings: GlobalSettings;
  showToast: (message: string, type?: ToastState['type']) => void;
  showConfirm: (options: Omit<ConfirmState, 'isOpen'>) => void;
  onPrint: (payload: PrintPayload) => void;
}

interface ReviewModalState {
  entry: LeaderboardEntry;
  questions: Question[];
  userAnswers: UserAnswer[];
  loading: boolean;
}

type AdminTab = 'quizzes' | 'users' | 'leaderboard' | 'categories' | 'settings';

export function AdminDashboard({
  customQuizzes,
  categories,
  globalSettings,
  showToast,
  showConfirm,
  onPrint,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('quizzes');
  const [isCreating, setIsCreating] = useState(false);
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [csvText, setCsvText] = useState('');
  const [newQuiz, setNewQuiz] = useState<{
    title: string;
    description: string;
    timeLimit: number;
    category: string;
    accessCode: string;
    questions: Question[];
  }>({
    title: '',
    description: '',
    timeLimit: 600,
    category: categories[0]?.name || 'General',
    accessCode: '',
    questions: [],
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // User Management (paginated)
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [lastUserDoc, setLastUserDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreUsers, setHasMoreUsers] = useState(false);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | UserStatus>('all');

  // Category Management
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryRequiresAccessCode, setNewCategoryRequiresAccessCode] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');
  const [editCategoryRequiresAccessCode, setEditCategoryRequiresAccessCode] = useState(false);

  // Leaderboard Export & Review
  const [exportQuizId, setExportQuizId] = useState<string>('all');
  const [exportLimit, setExportLimit] = useState<number>(50);
  const [exportData, setExportData] = useState<LeaderboardEntry[]>([]);
  const [isFetchingExport, setIsFetchingExport] = useState(false);
  const [clearCategory, setClearCategory] = useState<string>('all');
  const [isClearing, setIsClearing] = useState(false);
  const [reviewState, setReviewState] = useState<ReviewModalState | null>(null);

  useEffect(() => {
    if (activeTab === 'users' && users.length === 0) {
      void fetchUsers(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!reviewState) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReviewState(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewState]);

  const isProtectedPrimaryAdmin = (u: UserProfile): boolean =>
    u.id === PRIMARY_ADMIN_UID ||
    u.uid === PRIMARY_ADMIN_UID ||
    u.email === PRIMARY_ADMIN_EMAIL;

  const fetchUsers = async (reset = false) => {
    setIsLoadingUsers(true);
    try {
      const usersQuery =
        reset || !lastUserDoc
          ? query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(LIMITS.MAX_LIST_PAGE))
          : query(
              collection(db, 'users'),
              orderBy('createdAt', 'desc'),
              startAfter(lastUserDoc),
              limit(LIMITS.MAX_LIST_PAGE)
            );

      const snapshot = await getDocs(usersQuery);
      const fetched = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as UserProfile),
        id: docSnap.id,
      }));

      setUsers((prev) => (reset ? fetched : [...prev, ...fetched]));
      setLastUserDoc(snapshot.docs[snapshot.docs.length - 1] ?? null);
      setHasMoreUsers(snapshot.docs.length === LIMITS.MAX_LIST_PAGE);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'users');
      showToast('Failed to load users.', 'error');
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const matchesSearch =
        !q ||
        (u.displayName ?? '').toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.id ?? '').toLowerCase().includes(q);
      const matchesRole = roleFilter === 'all' || (u.role || 'user') === roleFilter;
      const matchesStatus = statusFilter === 'all' || (u.status || 'active') === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const toggleAdminRole = async (userId: string, currentRole: UserRole) => {
    const newRole: UserRole = currentRole === 'admin' ? 'user' : 'admin';
    try {
      await updateDoc(doc(db, 'users', userId), {
        role: newRole,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)));
      showToast(`Role updated to ${newRole}.`, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const toggleUserStatus = async (userId: string, currentStatus: UserStatus) => {
    const newStatus: UserStatus = currentStatus === 'deactivated' ? 'active' : 'deactivated';
    try {
      await updateDoc(doc(db, 'users', userId), {
        status: newStatus,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status: newStatus } : u)));
      showToast(
        newStatus === 'deactivated' ? 'User deactivated.' : 'User reactivated.',
        'success'
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const handleBulkDeleteUsers = () => {
    const deletableIds: string[] = Array.from<string>(selectedUserIds).filter((id) => {
      const target = users.find((u) => u.id === id);
      return target ? !isProtectedPrimaryAdmin(target) : false;
    });

    if (deletableIds.length === 0) {
      showToast('Select at least one non-admin user to delete.', 'info');
      return;
    }

    showConfirm({
      title: 'Delete Users',
      message: `Permanently delete ${deletableIds.length} user record(s)? This cannot be undone.`,
      isDanger: true,
      confirmText: 'Delete Selected',
      onConfirm: async () => {
        try {
          for (let i = 0; i < deletableIds.length; i += LIMITS.BATCH_DELETE_SIZE) {
            const chunk = deletableIds.slice(i, i + LIMITS.BATCH_DELETE_SIZE);
            const batch = writeBatch(db);
            chunk.forEach((id) => batch.delete(doc(db, 'users', id)));
            await batch.commit();
          }
          const deletedSet = new Set(deletableIds);
          setUsers((prev) => prev.filter((u) => !(u.id && deletedSet.has(u.id))));
          setSelectedUserIds(new Set());
          showToast('Selected users deleted.', 'success');
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'users/bulk');
        }
      },
    });
  };

  const handleSelectUser = (userId: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const selectableFilteredUsers = filteredUsers.filter(
    (u): u is UserProfile & { id: string } => Boolean(u.id) && !isProtectedPrimaryAdmin(u)
  );

  const handleSelectAllUsers = () => {
    if (
      selectableFilteredUsers.length > 0 &&
      selectedUserIds.size === selectableFilteredUsers.length
    ) {
      setSelectedUserIds(new Set());
    } else {
      setSelectedUserIds(new Set(selectableFilteredUsers.map((u) => u.id)));
    }
  };

  const resetQuizForm = () => {
    setIsCreating(false);
    setEditingQuizId(null);
    setCsvText('');
    setNewQuiz({
      title: '',
      description: '',
      timeLimit: 600,
      category: categories[0]?.name || 'General',
      accessCode: '',
      questions: [],
    });
  };

  const handleEditQuiz = (quiz: Quiz) => {
    setEditingQuizId(quiz.id);
    setNewQuiz({
      title: quiz.title,
      description: quiz.description,
      timeLimit: quiz.timeLimit,
      category: quiz.category || 'General',
      accessCode: quiz.accessCode || '',
      questions: JSON.parse(JSON.stringify(quiz.questions)) as Question[],
    });
    setIsCreating(true);
  };

  const handleAddQuestion = () => {
    setNewQuiz((prev) => ({
      ...prev,
      questions: [
        ...prev.questions,
        {
          id: generateId(),
          type: 'multiple_choice',
          text: '',
          options: ['', '', '', ''],
          correctAnswer: 0,
          correctAnswerText: '',
          explanation: '',
        },
      ],
    }));
  };

  const handleQuestionFieldChange = (
    index: number,
    field: 'text' | 'explanation' | 'correctAnswer' | 'type' | 'correctAnswerText',
    value: string
  ) => {
    setNewQuiz((prev) => {
      const updated = prev.questions.map((q, i) => {
        if (i !== index) return q;
        if (field === 'correctAnswer') {
          const parsed = Number.parseInt(value, 10);
          return { ...q, correctAnswer: Number.isNaN(parsed) ? 0 : parsed };
        }
        if (field === 'type') {
          return { ...q, type: value as QuestionType };
        }
        return { ...q, [field]: value };
      });
      return { ...prev, questions: updated };
    });
  };

  const handleOptionChange = (qIndex: number, oIndex: number, value: string) => {
    setNewQuiz((prev) => ({
      ...prev,
      questions: prev.questions.map((q, i) => {
        if (i !== qIndex) return q;
        const options = [...q.options];
        options[oIndex] = value;
        return { ...q, options };
      }),
    }));
  };

  const handleRemoveQuestion = (index: number) => {
    setNewQuiz((prev) => ({
      ...prev,
      questions: prev.questions.filter((_, i) => i !== index),
    }));
  };

  const handleParseCsv = () => {
    try {
      const parsed = parseCsvQuestions(csvText);
      setNewQuiz((prev) => ({ ...prev, questions: [...prev.questions, ...parsed] }));
      setCsvText('');
      showToast(`Imported ${parsed.length} question(s) from CSV.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to parse CSV.', 'error');
    }
  };

  const selectedCategoryObj = categories.find(
    (cat) => cat.name === (newQuiz.category || 'General')
  );
  const categoryRequiresAccessCode = selectedCategoryObj?.requiresAccessCode === true;

  const handleSaveQuiz = async () => {
    const title = newQuiz.title.trim();
    const description = newQuiz.description.trim();
    const category = (newQuiz.category || 'General').trim();
    const accessCode = categoryRequiresAccessCode ? newQuiz.accessCode.trim() : '';
    const timeLimit = Math.floor(Number(newQuiz.timeLimit));

    if (!title || title.length > LIMITS.QUIZ_TITLE_MAX) {
      showToast(`Quiz title must be between 1 and ${LIMITS.QUIZ_TITLE_MAX} characters.`, 'error');
      return;
    }
    if (!description || description.length > LIMITS.QUIZ_DESCRIPTION_MAX) {
      showToast(
        `Quiz description must be between 1 and ${LIMITS.QUIZ_DESCRIPTION_MAX} characters.`,
        'error'
      );
      return;
    }
    if (
      !Number.isInteger(timeLimit) ||
      timeLimit < LIMITS.MIN_TIME_LIMIT_SECONDS ||
      timeLimit > LIMITS.MAX_TIME_LIMIT_SECONDS
    ) {
      showToast(
        `Time limit must be between ${LIMITS.MIN_TIME_LIMIT_SECONDS} and ${LIMITS.MAX_TIME_LIMIT_SECONDS} seconds.`,
        'error'
      );
      return;
    }
    if (newQuiz.questions.length === 0 || newQuiz.questions.length > LIMITS.MAX_QUESTIONS) {
      showToast(`Add between 1 and ${LIMITS.MAX_QUESTIONS} questions.`, 'error');
      return;
    }
    if (categoryRequiresAccessCode && (!accessCode || accessCode.length > LIMITS.ACCESS_CODE_MAX)) {
      showToast('Please set a valid access code for this protected category.', 'error');
      return;
    }

    for (let i = 0; i < newQuiz.questions.length; i++) {
      const q = newQuiz.questions[i];
      if (!q.text.trim()) {
        showToast(`Question ${i + 1} is missing question text.`, 'error');
        return;
      }
      if (q.type === 'fill_in_the_blank') {
        if (!q.correctAnswerText?.trim()) {
          showToast(`Question ${i + 1} needs at least one accepted answer.`, 'error');
          return;
        }
      } else {
        if (q.options.some((opt) => !opt.trim())) {
          showToast(`Question ${i + 1} has an empty option.`, 'error');
          return;
        }
        if (q.correctAnswer < 0 || q.correctAnswer >= q.options.length) {
          showToast(`Question ${i + 1} has an invalid correct answer index.`, 'error');
          return;
        }
      }
    }

    const sanitizedQuestions: Question[] = newQuiz.questions.map((q) => ({
      id: q.id || generateId(),
      type: q.type || 'multiple_choice',
      text: q.text.trim(),
      options: q.type === 'fill_in_the_blank' ? [] : q.options.map((opt) => opt.trim()),
      correctAnswer: q.type === 'fill_in_the_blank' ? 0 : q.correctAnswer,
      correctAnswerText: q.type === 'fill_in_the_blank' ? (q.correctAnswerText || '').trim() : '',
      explanation: (q.explanation || '').trim(),
    }));

    setIsSubmitting(true);
    try {
      if (editingQuizId) {
        await updateDoc(doc(db, 'quizzes', editingQuizId), {
          title,
          description,
          category,
          timeLimit,
          accessCode,
          questions: sanitizedQuestions,
          updatedAt: serverTimestamp(),
        });
        showToast('Quiz updated successfully.', 'success');
      } else {
        await addDoc(collection(db, 'quizzes'), {
          id: generateId(),
          title,
          description,
          category,
          timeLimit,
          accessCode,
          questions: sanitizedQuestions,
          session: 'all',
          isActive: true,
          createdBy: auth.currentUser?.uid ?? '',
          createdAt: serverTimestamp(),
        });
        showToast('Quiz created successfully.', 'success');
      }
      resetQuizForm();
    } catch (error) {
      handleFirestoreError(
        error,
        editingQuizId ? OperationType.UPDATE : OperationType.CREATE,
        editingQuizId ? `quizzes/${editingQuizId}` : 'quizzes'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteQuiz = (id: string) => {
    showConfirm({
      title: 'Delete Quiz',
      message: 'Are you sure you want to permanently delete this quiz?',
      isDanger: true,
      confirmText: 'Delete',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'quizzes', id));
          showToast('Quiz deleted successfully.', 'success');
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `quizzes/${id}`);
        }
      },
    });
  };

  const toggleQuizStatus = async (quizId: string, currentStatus: boolean) => {
    try {
      await updateDoc(doc(db, 'quizzes', quizId), {
        isActive: !currentStatus,
        updatedAt: serverTimestamp(),
      });
      showToast(`Quiz ${!currentStatus ? 'activated' : 'deactivated'}.`, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `quizzes/${quizId}`);
    }
  };

  const loadReviewDetails = async (
    entry: LeaderboardEntry
  ): Promise<{ questions: Question[]; userAnswers: UserAnswer[] }> => {
    // 1. Prefer private review subcollection
    try {
      const reviewSnap = await getDoc(doc(db, 'scores', entry.id, 'review', 'data'));
      if (reviewSnap.exists()) {
        const data = reviewSnap.data() as ScoreReviewData;
        return {
          questions: Array.isArray(data.questions) ? data.questions : [],
          userAnswers: Array.isArray(data.userAnswers) ? data.userAnswers : [],
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `scores/${entry.id}/review/data`);
    }

    // 2. Fallback to legacy inline fields on historical score records
    if (Array.isArray(entry.questions) && entry.questions.length > 0) {
      return {
        questions: entry.questions,
        userAnswers: Array.isArray(entry.userAnswers) ? entry.userAnswers : [],
      };
    }

    // 3. Fallback to current quiz definition (without student choices)
    const fallbackQuiz = customQuizzes.find((q) => q.id === entry.quizId);
    return {
      questions: fallbackQuiz?.questions ?? [],
      userAnswers: Array.isArray(entry.userAnswers) ? entry.userAnswers : [],
    };
  };

  const handleOpenReview = async (entry: LeaderboardEntry) => {
    setReviewState({ entry, questions: [], userAnswers: [], loading: true });
    const details = await loadReviewDetails(entry);
    setReviewState({ entry, ...details, loading: false });
  };

  const handlePrintStudentReport = async (entry: LeaderboardEntry) => {
    const details =
      reviewState && reviewState.entry.id === entry.id && !reviewState.loading
        ? { questions: reviewState.questions, userAnswers: reviewState.userAnswers }
        : await loadReviewDetails(entry);
    onPrint({ kind: 'student_report', entry, ...details });
  };

  const handlePrintLeaderboard = () => {
    const quizTitle =
      exportQuizId === 'all'
        ? 'All Quizzes'
        : customQuizzes.find((q) => q.id === exportQuizId)?.title || 'Quiz';
    onPrint({ kind: 'leaderboard', title: quizTitle, entries: exportData });
  };

  const fetchExportData = async () => {
    const boundedLimit = Math.min(1000, Math.max(1, Math.floor(exportLimit) || 50));
    setIsFetchingExport(true);
    try {
      const exportQuery =
        exportQuizId === 'all'
          ? query(
              collection(db, 'scores'),
              orderBy('score', 'desc'),
              orderBy('createdAt', 'asc'),
              orderBy('timeTaken', 'asc'),
              limit(boundedLimit)
            )
          : query(
              collection(db, 'scores'),
              where('quizId', '==', exportQuizId),
              orderBy('score', 'desc'),
              orderBy('createdAt', 'asc'),
              orderBy('timeTaken', 'asc'),
              limit(boundedLimit)
            );
      const snapshot = await getDocs(exportQuery);
      const data = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })) as LeaderboardEntry[];
      setExportData(data);
      if (data.length === 0) {
        showToast('No scores found for the selected criteria.', 'info');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'scores');
      showToast('Failed to fetch leaderboard data.', 'error');
    } finally {
      setIsFetchingExport(false);
    }
  };

  const handleClearLeaderboard = () => {
    showConfirm({
      title: 'Clear Leaderboard',
      message: `Permanently delete ${
        clearCategory === 'all' ? 'all' : `${clearCategory}`
      } leaderboard entries and their answer snapshots? This cannot be undone.`,
      isDanger: true,
      confirmText: 'Clear Now',
      onConfirm: async () => {
        setIsClearing(true);
        try {
          let totalDeleted = 0;
          // Loop in bounded pages (200 scores -> up to 400 batch ops including review/data delete)
          while (true) {
            const pageQuery =
              clearCategory === 'all'
                ? query(collection(db, 'scores'), limit(200))
                : query(collection(db, 'scores'), where('category', '==', clearCategory), limit(200));
            const snapshot = await getDocs(pageQuery);
            if (snapshot.empty) break;

            const batch = writeBatch(db);
            snapshot.docs.forEach((scoreDoc) => {
              batch.delete(doc(db, 'scores', scoreDoc.id, 'review', 'data'));
              batch.delete(scoreDoc.ref);
            });
            await batch.commit();
            totalDeleted += snapshot.docs.length;
            if (snapshot.docs.length < 200) break;
          }

          if (totalDeleted === 0) {
            showToast('No entries found to clear.', 'info');
          } else {
            showToast(`Cleared ${totalDeleted} leaderboard entry(ies).`, 'success');
          }
          setExportData([]);
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'scores');
          showToast('Failed to clear leaderboard.', 'error');
        } finally {
          setIsClearing(false);
        }
      },
    });
  };

  const handleUpdateSettings = async (key: keyof Pick<GlobalSettings, 'allowAccountCreation'>, value: boolean) => {
    try {
      await setDoc(
        doc(db, 'settings', 'global'),
        {
          allowAccountCreation: key === 'allowAccountCreation' ? value : globalSettings.allowAccountCreation,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast('Settings updated.', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'settings/global');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name || name.length > LIMITS.CATEGORY_NAME_MAX) {
      showToast(`Category name must be 1–${LIMITS.CATEGORY_NAME_MAX} characters.`, 'error');
      return;
    }
    setIsAddingCategory(true);
    try {
      await addDoc(collection(db, 'categories'), {
        name,
        requiresAccessCode: newCategoryRequiresAccessCode,
        createdAt: serverTimestamp(),
      });
      setNewCategoryName('');
      setNewCategoryRequiresAccessCode(false);
      showToast('Category added successfully.', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'categories');
    } finally {
      setIsAddingCategory(false);
    }
  };

  const handleUpdateCategory = async (id: string) => {
    const name = editCategoryName.trim();
    if (!name || name.length > LIMITS.CATEGORY_NAME_MAX) {
      showToast(`Category name must be 1–${LIMITS.CATEGORY_NAME_MAX} characters.`, 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'categories', id), {
        name,
        requiresAccessCode: editCategoryRequiresAccessCode,
        updatedAt: serverTimestamp(),
      });
      setEditingCategoryId(null);
      showToast('Category updated successfully.', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `categories/${id}`);
    }
  };

  const handleDeleteCategory = (id: string) => {
    showConfirm({
      title: 'Delete Category',
      message: 'Delete this category? Existing quizzes keep their text label but lose the category filter.',
      isDanger: true,
      confirmText: 'Delete',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'categories', id));
          showToast('Category deleted.', 'success');
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `categories/${id}`);
        }
      },
    });
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-4">
          <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900">
            Admin Dashboard
          </h1>
          <div className="flex gap-5 overflow-x-auto pb-1 sm:pb-0 scrollbar-hide -mx-5 px-5 sm:mx-0 sm:px-0">
            {(
              [
                { id: 'quizzes', label: 'Quizzes', icon: FileText },
                { id: 'users', label: 'Users', icon: Users },
                { id: 'leaderboard', label: 'Scores', icon: Trophy },
                { id: 'categories', label: 'Categories', icon: Layout },
                { id: 'settings', label: 'Settings', icon: Settings },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setIsCreating(false);
                }}
                className={`text-sm font-medium pb-2 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === id
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
        {activeTab === 'quizzes' && (
          <button
            type="button"
            onClick={isCreating ? resetQuizForm : () => setIsCreating(true)}
            className="bg-slate-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors w-full sm:w-auto whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isCreating ? <ArrowLeft className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {isCreating ? 'Back to List' : 'Create Quiz'}
          </button>
        )}
      </div>

      {activeTab === 'quizzes' &&
        (isCreating ? (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-black/5 space-y-8 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-xs font-bold text-black/40 uppercase tracking-widest block">
                  Quiz Title
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.QUIZ_TITLE_MAX}
                  value={newQuiz.title}
                  onChange={(e) => setNewQuiz((prev) => ({ ...prev, title: e.target.value }))}
                  className="w-full bg-black/5 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                  placeholder="e.g. General Knowledge Quiz"
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold text-black/40 uppercase tracking-widest block">
                  Category
                </label>
                <select
                  value={newQuiz.category}
                  onChange={(e) => setNewQuiz((prev) => ({ ...prev, category: e.target.value }))}
                  className="w-full bg-black/5 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                  {categories.length === 0 && <option value="General">General</option>}
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold text-black/40 uppercase tracking-widest block">
                  Time Limit (seconds)
                </label>
                <input
                  type="number"
                  min={LIMITS.MIN_TIME_LIMIT_SECONDS}
                  max={LIMITS.MAX_TIME_LIMIT_SECONDS}
                  value={newQuiz.timeLimit}
                  onChange={(e) =>
                    setNewQuiz((prev) => ({
                      ...prev,
                      timeLimit: Number.parseInt(e.target.value, 10) || 0,
                    }))
                  }
                  className="w-full bg-black/5 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-emerald-500 outline-none text-sm"
                />
              </div>
              {categoryRequiresAccessCode && (
                <div className="space-y-2">
                  <label className="text-xs font-medium text-amber-800 block">
                    Quiz Access Code
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.ACCESS_CODE_MAX}
                    value={newQuiz.accessCode}
                    onChange={(e) => setNewQuiz((prev) => ({ ...prev, accessCode: e.target.value }))}
                    className="w-full bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-amber-500 outline-none text-amber-950 font-medium text-sm"
                    placeholder="e.g. MATH2026"
                    required
                  />
                  <p className="text-[11px] text-amber-700">
                    Students must enter this passcode before starting the quiz.
                  </p>
                </div>
              )}
              <div className="md:col-span-2 space-y-2">
                <label className="text-xs font-bold text-black/40 uppercase tracking-widest block">
                  Description
                </label>
                <textarea
                  maxLength={LIMITS.QUIZ_DESCRIPTION_MAX}
                  value={newQuiz.description}
                  onChange={(e) => setNewQuiz((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-black/5 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-emerald-500 outline-none h-24 resize-none text-sm"
                  placeholder="Briefly describe the quiz content..."
                />
              </div>
            </div>

            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-black/5 pb-4">
                <h3 className="text-xl font-semibold">Questions ({newQuiz.questions.length})</h3>
                <button
                  type="button"
                  onClick={handleAddQuestion}
                  className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Question
                </button>
              </div>

              <div className="bg-amber-50 p-5 rounded-2xl border border-amber-100 space-y-3">
                <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                  <Upload className="w-4 h-4" /> Import Multiple-Choice from CSV
                </div>
                <p className="text-xs text-amber-800/80">
                  Format: Question, Option 1, Option 2, Option 3, Option 4, CorrectIndex(0-3),
                  Explanation(optional). Wrap fields containing commas in double quotes.
                </p>
                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder='What is 2+2?, 3, 4, 5, 6, 1, "Basic addition"'
                  className="w-full bg-white border border-amber-200 rounded-xl px-4 py-3 text-sm font-mono h-28 focus:ring-2 focus:ring-amber-500 outline-none"
                />
                <button
                  type="button"
                  onClick={handleParseCsv}
                  className="bg-amber-600 text-white px-4 py-2 rounded-xl text-xs font-semibold hover:bg-amber-700 transition-colors cursor-pointer"
                >
                  Parse & Add CSV Questions
                </button>
              </div>

              <div className="space-y-5">
                {newQuiz.questions.map((q, idx) => {
                  const qType: QuestionType = q.type || 'multiple_choice';
                  return (
                    <div
                      key={q.id || idx}
                      className="p-5 sm:p-6 bg-black/[0.03] rounded-2xl space-y-4 relative border border-black/5"
                    >
                      <button
                        type="button"
                        onClick={() => handleRemoveQuestion(idx)}
                        aria-label={`Remove question ${idx + 1}`}
                        className="absolute top-4 right-4 text-black/30 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pr-6">
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                            Question {idx + 1}
                          </label>
                          <input
                            type="text"
                            maxLength={LIMITS.QUESTION_TEXT_MAX}
                            value={q.text}
                            onChange={(e) => handleQuestionFieldChange(idx, 'text', e.target.value)}
                            className="w-full bg-white border border-black/5 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                            placeholder="Enter the question text..."
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                            Question Type
                          </label>
                          <select
                            value={qType}
                            onChange={(e) => handleQuestionFieldChange(idx, 'type', e.target.value)}
                            className="w-full bg-white border border-black/5 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                          >
                            <option value="multiple_choice">Multiple Choice</option>
                            <option value="fill_in_the_blank">Fill in the Blank</option>
                          </select>
                        </div>
                      </div>

                      {qType === 'fill_in_the_blank' ? (
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                            Accepted Answer(s)
                          </label>
                          <input
                            type="text"
                            value={q.correctAnswerText || ''}
                            onChange={(e) =>
                              handleQuestionFieldChange(idx, 'correctAnswerText', e.target.value)
                            }
                            className="w-full bg-white border border-black/5 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                            placeholder="Use commas or || for alternatives (e.g. Earth || The Earth)"
                          />
                          <p className="text-[11px] text-black/45">
                            Case-insensitive and whitespace-normalized. Use <code>||</code> if an
                            answer contains a comma (e.g., <code>1,000 || 1000</code>).
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {q.options.map((opt, oIdx) => (
                              <div key={oIdx} className="space-y-1">
                                <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                                  Option {oIdx + 1}
                                </label>
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => handleOptionChange(idx, oIdx, e.target.value)}
                                  className="w-full bg-white border border-black/5 rounded-xl px-4 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                />
                              </div>
                            ))}
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                              Correct Option
                            </label>
                            <select
                              value={q.correctAnswer}
                              onChange={(e) =>
                                handleQuestionFieldChange(idx, 'correctAnswer', e.target.value)
                              }
                              className="w-full bg-white border border-black/5 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                            >
                              {q.options.map((_, oIdx) => (
                                <option key={oIdx} value={oIdx}>
                                  Option {oIdx + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      )}

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                          Explanation (Optional)
                        </label>
                        <input
                          type="text"
                          value={q.explanation}
                          onChange={(e) =>
                            handleQuestionFieldChange(idx, 'explanation', e.target.value)
                          }
                          className="w-full bg-white border border-black/5 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                          placeholder="Why is this the correct answer?"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleSaveQuiz}
                disabled={isSubmitting}
                className="w-full bg-emerald-600 text-white py-4 rounded-2xl font-bold text-base shadow-sm hover:bg-emerald-700 transition-all disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting
                  ? editingQuizId
                    ? 'Updating Quiz...'
                    : 'Creating Quiz...'
                  : editingQuizId
                    ? 'Update Quiz'
                    : 'Save & Publish Quiz'}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {customQuizzes.map((quiz) => (
              <div
                key={quiz.id}
                className="bg-white p-5 rounded-2xl border border-slate-200/80 flex items-center justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleQuizStatus(quiz.id, quiz.isActive !== false)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
                      quiz.isActive !== false ? 'bg-emerald-600' : 'bg-slate-200'
                    }`}
                    title={quiz.isActive !== false ? 'Deactivate Quiz' : 'Activate Quiz'}
                    aria-label={quiz.isActive !== false ? 'Deactivate Quiz' : 'Activate Quiz'}
                  >
                    <div
                      className={`w-5 h-5 bg-white rounded-full shadow-xs transition-transform ${
                        quiz.isActive !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                  <div className="space-y-0.5 min-w-0">
                    <h4 className="font-semibold text-sm text-slate-900 truncate">{quiz.title}</h4>
                    <p className="text-xs text-slate-500 tabular-nums">
                      <span
                        className={
                          quiz.isActive !== false
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-600 font-medium'
                        }
                      >
                        {quiz.isActive !== false ? 'Active' : 'Inactive'}
                      </span>{' '}
                      · {quiz.questions.length} Q · {formatDurationLabel(quiz.timeLimit)}
                    </p>
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditQuiz(quiz)}
                    className="p-2 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                    title="Edit Quiz"
                    aria-label={`Edit ${quiz.title}`}
                  >
                    <Edit className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteQuiz(quiz.id)}
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    title="Delete Quiz"
                    aria-label={`Delete ${quiz.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {customQuizzes.length === 0 && (
              <div className="md:col-span-2 text-center py-16 bg-white rounded-2xl border border-dashed border-slate-300">
                <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <p className="text-slate-500 text-sm">No quizzes created yet.</p>
              </div>
            )}
          </div>
        ))}

      {activeTab === 'users' && (
        <div className="bg-white rounded-2xl sm:rounded-3xl border border-black/5 overflow-hidden shadow-sm">
          <div className="p-4 sm:p-6 border-b border-black/5 bg-black/[0.02] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-bold text-base sm:text-lg flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-600" />
                Registered Users ({filteredUsers.length}
                {hasMoreUsers ? '+' : ''})
              </h3>
              <div className="flex items-center gap-2">
                {selectedUserIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleBulkDeleteUsers}
                    className="bg-red-50 text-red-700 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-red-100 transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete ({selectedUserIds.size})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void fetchUsers(true)}
                  className="p-2 text-black/40 hover:text-emerald-600 transition-all cursor-pointer"
                  title="Refresh Users"
                  aria-label="Refresh Users"
                >
                  <RefreshCcw className={`w-4 h-4 ${isLoadingUsers ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-black/25" />
                <input
                  type="text"
                  placeholder="Search loaded users..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-black/5 border-none rounded-xl pl-11 pr-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-black/25 shrink-0" />
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                  className="flex-1 bg-black/5 border-none rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                >
                  <option value="all">All Roles</option>
                  <option value="admin">Admins</option>
                  <option value="user">Students</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-black/25 shrink-0" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | UserStatus)}
                  className="flex-1 bg-black/5 border-none rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="deactivated">Deactivated</option>
                </select>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-black/[0.01]">
                  <th className="px-5 py-3.5 w-12">
                    <input
                      type="checkbox"
                      checked={
                        selectableFilteredUsers.length > 0 &&
                        selectedUserIds.size === selectableFilteredUsers.length
                      }
                      onChange={handleSelectAllUsers}
                      aria-label="Select all users"
                      className="w-4 h-4 rounded border-black/15 text-emerald-600 focus:ring-emerald-500"
                    />
                  </th>
                  <th className="px-5 py-3.5 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                    User
                  </th>
                  <th className="px-5 py-3.5 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                    Role
                  </th>
                  <th className="px-5 py-3.5 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                    Status
                  </th>
                  <th className="px-5 py-3.5 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                    Joined
                  </th>
                  <th className="px-5 py-3.5 text-[10px] font-bold text-black/30 uppercase tracking-widest text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {filteredUsers.map((u) => {
                  const rowId = u.id || u.uid;
                  const protectedAdmin = isProtectedPrimaryAdmin(u);
                  return (
                    <tr
                      key={rowId}
                      className={`hover:bg-black/[0.01] transition-colors ${
                        u.status === 'deactivated' ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <input
                          type="checkbox"
                          checked={selectedUserIds.has(rowId)}
                          onChange={() => handleSelectUser(rowId)}
                          disabled={protectedAdmin}
                          aria-label={`Select ${u.displayName}`}
                          className="w-4 h-4 rounded border-black/15 text-emerald-600 focus:ring-emerald-500 disabled:opacity-30"
                        />
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-col">
                          <span className="font-semibold text-sm">{u.displayName}</span>
                          {u.email && <span className="text-[11px] text-emerald-700">{u.email}</span>}
                          <span className="text-[10px] text-black/30 font-mono">{rowId}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            u.role === 'admin'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-black/5 text-black/50'
                          }`}
                        >
                          {u.role || 'user'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            u.status === 'deactivated'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {u.status || 'active'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-black/45">
                        {formatTimestamp(u.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void toggleAdminRole(rowId, u.role || 'user')}
                            disabled={protectedAdmin}
                            className="p-2 rounded-xl text-black/30 hover:text-emerald-600 hover:bg-emerald-50 disabled:opacity-30 cursor-pointer"
                            title={u.role === 'admin' ? 'Revoke Admin' : 'Make Admin'}
                          >
                            {u.role === 'admin' ? (
                              <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <ShieldAlert className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleUserStatus(rowId, u.status || 'active')}
                            disabled={protectedAdmin}
                            className="p-2 rounded-xl text-black/30 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 cursor-pointer"
                            title={
                              u.status === 'deactivated' ? 'Activate Account' : 'Deactivate Account'
                            }
                          >
                            {u.status === 'deactivated' ? (
                              <UserCheck className="w-4 h-4 text-red-600" />
                            ) : (
                              <UserX className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              showConfirm({
                                title: 'Delete User',
                                message: `Permanently delete ${u.displayName}?`,
                                isDanger: true,
                                confirmText: 'Delete',
                                onConfirm: async () => {
                                  try {
                                    await deleteDoc(doc(db, 'users', rowId));
                                    setUsers((prev) => prev.filter((item) => (item.id || item.uid) !== rowId));
                                    showToast('User deleted.', 'success');
                                  } catch (error) {
                                    handleFirestoreError(error, OperationType.DELETE, `users/${rowId}`);
                                  }
                                },
                              })
                            }
                            disabled={protectedAdmin}
                            className="p-2 rounded-xl text-black/30 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 cursor-pointer"
                            title="Delete User"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && !isLoadingUsers && (
                  <tr>
                    <td colSpan={6} className="px-6 py-16 text-center text-black/40 text-sm">
                      No users match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {hasMoreUsers && (
            <div className="p-4 border-t border-black/5 flex justify-center">
              <button
                type="button"
                disabled={isLoadingUsers}
                onClick={() => void fetchUsers(false)}
                className="px-6 py-2.5 rounded-xl bg-black/5 text-sm font-semibold hover:bg-black/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isLoadingUsers ? 'Loading...' : 'Load More Users'}
              </button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'leaderboard' && (
        <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-black/5 space-y-6 shadow-sm">
          <div className="bg-red-50/70 p-4 sm:p-6 rounded-2xl border border-red-100 space-y-4">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-red-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" />
                Bulk Clear Leaderboard
              </h4>
              <p className="text-xs text-red-800/70">
                Permanently deletes score records and their private review snapshots.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1 space-y-1.5">
                <label className="text-[10px] font-bold text-red-900/50 uppercase tracking-widest block">
                  Clear by Category
                </label>
                <select
                  value={clearCategory}
                  onChange={(e) => setClearCategory(e.target.value)}
                  className="w-full bg-white border border-red-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-red-500 outline-none"
                >
                  <option value="all">All Categories (Complete Wipe)</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                  <option value="Uncategorized">Uncategorized</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleClearLeaderboard}
                disabled={isClearing}
                className="bg-red-600 text-white px-6 py-2.5 rounded-xl text-sm font-bold hover:bg-red-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {isClearing ? 'Clearing...' : 'Clear Selected'}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-end">
            <div className="flex-1 space-y-1.5">
              <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                Select Quiz
              </label>
              <select
                value={exportQuizId}
                onChange={(e) => setExportQuizId(e.target.value)}
                className="w-full bg-black/5 border-none rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
              >
                <option value="all">All Quizzes</option>
                {customQuizzes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full sm:w-44 space-y-1.5">
              <label className="text-[10px] font-bold text-black/40 uppercase tracking-widest block">
                Max Records
              </label>
              <input
                type="number"
                value={exportLimit}
                onChange={(e) => setExportLimit(Number.parseInt(e.target.value, 10) || 1)}
                className="w-full bg-black/5 border-none rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                min={1}
                max={1000}
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => void fetchExportData()}
                disabled={isFetchingExport}
                className="bg-black text-white px-6 py-3 rounded-xl text-sm font-semibold hover:bg-black/80 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCcw className={`w-4 h-4 ${isFetchingExport ? 'animate-spin' : ''}`} />
                {isFetchingExport ? 'Fetching...' : 'Fetch Data'}
              </button>
              {exportData.length > 0 && (
                <button
                  type="button"
                  onClick={handlePrintLeaderboard}
                  className="bg-emerald-600 text-white px-6 py-3 rounded-xl text-sm font-semibold hover:bg-emerald-700 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print List
                </button>
              )}
            </div>
          </div>

          {exportData.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/5">
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                      Rank
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                      Student
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                      Score
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                      Time
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest">
                      Date
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold text-black/30 uppercase tracking-widest text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {exportData.map((entry, idx) => (
                    <tr
                      key={entry.id}
                      className="border-b border-black/[0.03] hover:bg-black/[0.01] transition-colors"
                    >
                      <td className="px-4 py-3.5 font-mono text-sm text-black/45">#{idx + 1}</td>
                      <td className="px-4 py-3.5 font-semibold text-sm">{entry.displayName}</td>
                      <td className="px-4 py-3.5">
                        <span className="bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums">
                          {entry.score}/{entry.totalQuestions}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-sm text-black/45 tabular-nums">
                        {entry.timeTaken}s
                      </td>
                      <td className="px-4 py-3.5 text-sm text-black/45">
                        {formatTimestamp(entry.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenReview(entry)}
                            className="bg-emerald-50 text-emerald-800 hover:bg-emerald-100 px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                            title="Review Answers"
                          >
                            <Eye className="w-4 h-4" />
                            <span className="hidden md:inline">Review</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePrintStudentReport(entry)}
                            className="bg-black/5 text-black/70 hover:bg-black/10 px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                            title="Print Details"
                          >
                            <Printer className="w-4 h-4" />
                            <span className="hidden md:inline">Print</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-16 bg-black/[0.02] rounded-2xl border border-dashed border-black/10">
              <Trophy className="w-10 h-10 text-black/15 mx-auto mb-3" />
              <p className="text-black/40 text-sm">
                Select criteria and click Fetch Data to inspect leaderboard records.
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === 'categories' && (
        <div className="space-y-6">
          <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-black/5 space-y-6 shadow-sm">
            <div className="space-y-1">
              <h3 className="text-xl font-bold flex items-center gap-2">
                <Layout className="w-5 h-5 text-emerald-600" />
                Manage Categories
              </h3>
              <p className="text-sm text-black/45">Create and organize quiz categories.</p>
            </div>

            <form onSubmit={handleAddCategory} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  maxLength={LIMITS.CATEGORY_NAME_MAX}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Category name (e.g. Mathematics)"
                  className="flex-1 bg-black/5 border-none rounded-xl px-5 py-3.5 outline-none focus:ring-2 focus:ring-emerald-500 transition-all font-medium text-sm"
                />
                <button
                  type="submit"
                  disabled={isAddingCategory || !newCategoryName.trim()}
                  className="bg-emerald-600 text-white px-6 py-3.5 rounded-xl font-bold hover:bg-emerald-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {isAddingCategory ? 'Adding...' : 'Add Category'}
                </button>
              </div>
              <label className="flex items-center gap-2 px-1 text-xs sm:text-sm text-black/60 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newCategoryRequiresAccessCode}
                  onChange={(e) => setNewCategoryRequiresAccessCode(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-black/15"
                />
                Require an access passcode for quizzes in this category
              </label>
            </form>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="bg-white p-5 rounded-2xl border border-black/5 flex items-center justify-between group hover:shadow-md transition-all"
              >
                {editingCategoryId === cat.id ? (
                  <div className="flex-1 space-y-3">
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        type="text"
                        maxLength={LIMITS.CATEGORY_NAME_MAX}
                        value={editCategoryName}
                        onChange={(e) => setEditCategoryName(e.target.value)}
                        className="flex-1 bg-black/5 border-none rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleUpdateCategory(cat.id)}
                        className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                        aria-label="Save category"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(null)}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                        aria-label="Cancel category edit"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-black/60 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editCategoryRequiresAccessCode}
                        onChange={(e) => setEditCategoryRequiresAccessCode(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-black/15"
                      />
                      Requires access passcode
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1 min-w-0">
                      <h4 className="font-bold flex flex-wrap items-center gap-2">
                        <span className="truncate">{cat.name}</span>
                        {cat.requiresAccessCode && (
                          <span className="bg-amber-100 text-amber-800 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0">
                            Passcode
                          </span>
                        )}
                      </h4>
                      <p className="text-[10px] font-bold text-black/30 uppercase tracking-widest">
                        {customQuizzes.filter((q) => q.category === cat.name).length} Quizzes
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategoryId(cat.id);
                          setEditCategoryName(cat.name);
                          setEditCategoryRequiresAccessCode(Boolean(cat.requiresAccessCode));
                        }}
                        className="p-2 text-black/30 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all cursor-pointer"
                        aria-label={`Edit ${cat.name}`}
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="p-2 text-black/30 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all cursor-pointer"
                        aria-label={`Delete ${cat.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-black/5 space-y-6 shadow-sm">
          <div className="space-y-1">
            <h3 className="text-xl font-bold flex items-center gap-2">
              <Settings className="w-5 h-5 text-emerald-600" />
              Global Application Settings
            </h3>
            <p className="text-sm text-black/45">
              Changes take effect immediately across all connected devices.
            </p>
          </div>

          <div className="p-5 rounded-2xl border border-black/5 space-y-3 max-w-md">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="font-bold flex items-center gap-2 text-sm">
                  <UserCircle className="w-4 h-4 text-emerald-600" />
                  Account Creation
                </h4>
                <p className="text-xs text-black/45">Allow new students and guests to sign up.</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleUpdateSettings(
                    'allowAccountCreation',
                    !globalSettings.allowAccountCreation
                  )
                }
                aria-label="Toggle account creation"
                className={`w-12 h-7 rounded-full p-1 transition-all shrink-0 cursor-pointer ${
                  globalSettings.allowAccountCreation ? 'bg-emerald-600' : 'bg-black/15'
                }`}
              >
                <div
                  className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${
                    globalSettings.allowAccountCreation ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            <p
              className={`text-[10px] font-bold uppercase tracking-widest ${
                globalSettings.allowAccountCreation ? 'text-emerald-600' : 'text-red-500'
              }`}
            >
              Status: {globalSettings.allowAccountCreation ? 'Active' : 'Disabled'}
            </p>
          </div>

          <div className="bg-emerald-50 p-4 rounded-xl flex items-start gap-3">
            <Info className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-900 leading-relaxed">
              Disabling account creation stops new sign-ups while keeping existing users able to
              sign in and complete quizzes.
            </p>
          </div>
        </div>
      )}

      {reviewState && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 no-print"
          onClick={() => setReviewState(null)}
        >
          <div
            className="bg-white w-full max-w-3xl rounded-[28px] border border-black/5 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 sm:p-6 border-b border-black/5 flex items-center justify-between bg-[#fafafa]">
              <div>
                <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest block">
                  Admin Analytics
                </span>
                <h3 className="text-xl font-bold">Quiz Report & Review</h3>
              </div>
              <button
                type="button"
                onClick={() => setReviewState(null)}
                aria-label="Close review modal"
                className="p-2 text-black/40 hover:text-black hover:bg-black/5 rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 sm:p-8 overflow-y-auto space-y-6 flex-1">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 bg-[#fcfcfc] border border-black/5 p-5 rounded-2xl text-sm">
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Student
                  </span>
                  <span className="font-semibold">{reviewState.entry.displayName || 'Anonymous'}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Quiz
                  </span>
                  <span className="font-semibold">{reviewState.entry.quizTitle || 'Quiz'}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Category
                  </span>
                  <span className="font-semibold">
                    {reviewState.entry.category || 'Uncategorized'}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Score
                  </span>
                  <span className="font-bold text-emerald-600">
                    {reviewState.entry.score} / {reviewState.entry.totalQuestions} (
                    {Math.round(reviewState.entry.accuracy)}%)
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Time Taken
                  </span>
                  <span className="font-semibold">{reviewState.entry.timeTaken} seconds</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-black/30 uppercase tracking-widest block">
                    Date
                  </span>
                  <span className="font-semibold">
                    {formatTimestamp(reviewState.entry.createdAt, true)}
                  </span>
                </div>
              </div>

              {reviewState.loading ? (
                <div className="py-12 text-center text-sm text-black/40">
                  Loading private answer snapshot...
                </div>
              ) : (
                <div className="space-y-4">
                  {reviewState.userAnswers.length === 0 && (
                    <div className="bg-amber-50 text-amber-900 border border-amber-200 p-3.5 rounded-xl text-xs flex gap-2.5">
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        No per-question answer snapshot was recorded for this historical attempt.
                      </span>
                    </div>
                  )}

                  {reviewState.questions.map((q, qIdx) => {
                    const uAns = reviewState.userAnswers[qIdx];
                    const hasUserAnswer =
                      uAns !== undefined && uAns !== null && String(uAns) !== '';
                    const isUserCorrect = isAnswerCorrect(q, uAns);

                    if (q.type === 'fill_in_the_blank') {
                      return (
                        <div
                          key={`${q.id}-${qIdx}`}
                          className="border border-black/5 p-5 rounded-2xl bg-[#fafafa] space-y-3"
                        >
                          <p className="font-medium text-sm text-black/85">
                            <span className="text-black/30 font-mono text-xs mr-2">
                              {String(qIdx + 1).padStart(2, '0')}.
                            </span>
                            {q.text}
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div
                              className={`px-3 py-2.5 rounded-xl text-xs border ${
                                !hasUserAnswer
                                  ? 'bg-white border-black/5 text-black/50'
                                  : isUserCorrect
                                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                    : 'bg-red-50 text-red-900 border-red-200'
                              }`}
                            >
                              <span className="font-bold block text-[10px] uppercase tracking-wider opacity-60 mb-1">
                                Student Answer
                              </span>
                              <span className="text-sm font-medium">
                                {hasUserAnswer ? `"${String(uAns)}"` : 'No Answer'}
                              </span>
                            </div>
                            <div className="px-3 py-2.5 rounded-xl text-xs bg-emerald-50 text-emerald-900 border border-emerald-200">
                              <span className="font-bold block text-[10px] uppercase tracking-wider text-emerald-700/70 mb-1">
                                Accepted Answer(s)
                              </span>
                              <span className="text-sm font-semibold">
                                {q.correctAnswerText || 'N/A'}
                              </span>
                            </div>
                          </div>
                          {q.explanation && (
                            <p className="text-xs text-black/50 pt-2 border-t border-black/5">
                              <strong>Explanation:</strong> {q.explanation}
                            </p>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`${q.id}-${qIdx}`}
                        className="border border-black/5 p-5 rounded-2xl bg-[#fafafa] space-y-3"
                      >
                        <p className="font-medium text-sm text-black/85">
                          <span className="text-black/30 font-mono text-xs mr-2">
                            {String(qIdx + 1).padStart(2, '0')}.
                          </span>
                          {q.text}
                        </p>
                        <div className="space-y-2">
                          {q.options.map((opt, oIdx) => {
                            const isCorrectOpt = oIdx === q.correctAnswer;
                            const isChosen = hasUserAnswer && oIdx === uAns;
                            return (
                              <div
                                key={oIdx}
                                className={`px-3 py-2 rounded-xl text-xs flex items-center justify-between border ${
                                  isCorrectOpt
                                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200 font-medium'
                                    : isChosen
                                      ? 'bg-red-50 text-red-900 border-red-200'
                                      : 'bg-white border-black/5 text-black/60'
                                }`}
                              >
                                <span>{opt}</span>
                                <div className="flex gap-1.5 items-center">
                                  {isCorrectOpt && (
                                    <span className="bg-emerald-100 text-[9px] text-emerald-800 font-bold uppercase py-0.5 px-1.5 rounded-md">
                                      Correct
                                    </span>
                                  )}
                                  {isChosen && (
                                    <span
                                      className={`text-[9px] font-bold uppercase py-0.5 px-1.5 rounded-md ${
                                        isUserCorrect
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-red-600 text-white'
                                      }`}
                                    >
                                      Selected
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {q.explanation && (
                          <p className="text-xs text-black/50 pt-2 border-t border-black/5">
                            <strong>Explanation:</strong> {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="p-5 border-t border-black/5 flex justify-end gap-3 bg-[#fafafa]">
              <button
                type="button"
                onClick={() => setReviewState(null)}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-black/5 transition-all text-black/70 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={reviewState.loading}
                onClick={() => void handlePrintStudentReport(reviewState.entry)}
                className="bg-emerald-600 text-white px-5 py-2.5 rounded-xl text-xs font-semibold hover:bg-emerald-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
