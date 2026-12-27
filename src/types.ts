export interface Category {
  id: string;
  name: string;
  requiresAccessCode?: boolean;
}

export type QuestionType = 'multiple_choice' | 'fill_in_the_blank';

export interface Question {
  id: string;
  text: string;
  type?: QuestionType;
  options: string[];
  correctAnswer: number;
  correctAnswerText?: string;
  explanation: string;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  questions: Question[];
  session: number | 'all';
  timeLimit: number; // in seconds
  category?: string;
  isActive?: boolean;
  accessCode?: string;
  createdBy?: string;
  createdAt?: FirestoreTimestampLike;
  updatedAt?: FirestoreTimestampLike;
}

export interface FirestoreTimestampLike {
  seconds?: number;
  nanoseconds?: number;
  toDate?: () => Date;
}

export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'deactivated';

export interface UserProfile {
  id?: string;
  uid: string;
  displayName: string;
  photoURL?: string;
  phoneNumber?: string;
  email?: string;
  role?: UserRole;
  status?: UserStatus;
  createdAt?: FirestoreTimestampLike | string;
  updatedAt?: FirestoreTimestampLike | string;
}

export type UserAnswer = number | string | null;

export interface LeaderboardEntry {
  id: string;
  uid: string;
  displayName: string;
  photoURL?: string;
  quizId: string;
  quizTitle: string;
  category?: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  timeTaken: number;
  createdAt?: FirestoreTimestampLike;
  // Legacy inline review fields kept optional for historical records created before subcollection split
  userAnswers?: UserAnswer[];
  questions?: Question[];
}

export interface ScoreReviewData {
  uid: string;
  quizId: string;
  userAnswers: UserAnswer[];
  questions: Question[];
  createdAt?: FirestoreTimestampLike;
}

export interface GlobalSettings {
  allowAccountCreation: boolean;
  allowQuizAccess?: boolean;
  updatedAt?: FirestoreTimestampLike;
}

export interface ConfirmState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}

export interface ToastState {
  message: string;
  type: 'success' | 'error' | 'info';
}

export type AppView = 'home' | 'leaderboard' | 'admin';

export type PrintPayload =
  | { kind: 'leaderboard'; title: string; entries: LeaderboardEntry[] }
  | {
      kind: 'student_report';
      entry: LeaderboardEntry;
      questions: Question[];
      userAnswers: UserAnswer[];
    };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}
