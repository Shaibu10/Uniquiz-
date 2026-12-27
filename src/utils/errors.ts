import { auth } from '../firebase';
import { FirestoreErrorInfo, OperationType } from '../types';

export function emitFirestoreStatus(online: boolean, error?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('firestore-connection-status', {
        detail: { online, error },
      })
    );
  }
}

export function isOfflineOrConnectionError(error: unknown): boolean {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errorCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  const lower = errorMessage.toLowerCase();
  return (
    errorCode === 'unavailable' ||
    errorCode === 'deadline-exceeded' ||
    lower.includes('client is offline') ||
    lower.includes('could not reach cloud firestore backend') ||
    lower.includes('unavailable') ||
    lower.includes('unreachable') ||
    lower.includes('network') ||
    lower.includes('connection') ||
    lower.includes('could not reach') ||
    errorMessage.includes('The operation could not be completed')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errorMessage = error instanceof Error ? error.message : String(error);

  if (isOfflineOrConnectionError(error)) {
    console.warn(
      `Firestore network issue during ${operationType} on ${path}. Operating with cached data.`
    );
    emitFirestoreStatus(false, errorMessage);
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };

  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
