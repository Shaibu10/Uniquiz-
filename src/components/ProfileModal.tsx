import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Mail, Phone, User as UserIcon, X } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { LIMITS } from '../constants';
import { OperationType, ToastState, UserProfile } from '../types';
import { handleFirestoreError } from '../utils/errors';

interface ProfileModalProps {
  userProfile: UserProfile;
  onProfileUpdated: (updates: Pick<UserProfile, 'displayName' | 'email' | 'phoneNumber'>) => void;
  onClose: () => void;
  showToast: (message: string, type?: ToastState['type']) => void;
}

export function ProfileModal({
  userProfile,
  onProfileUpdated,
  onClose,
  showToast,
}: ProfileModalProps) {
  const [formData, setFormData] = useState({
    displayName: userProfile.displayName || '',
    email: userProfile.email || '',
    phoneNumber: userProfile.phoneNumber || '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const displayName = formData.displayName.trim();
    const email = formData.email.trim();
    const phoneNumber = formData.phoneNumber.trim();

    if (displayName.length < LIMITS.DISPLAY_NAME_MIN || displayName.length > LIMITS.DISPLAY_NAME_MAX) {
      showToast(`Display name must be between 1 and ${LIMITS.DISPLAY_NAME_MAX} characters.`, 'error');
      return;
    }

    if (email && !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
      showToast('Please enter a valid email address.', 'error');
      return;
    }

    if (phoneNumber.length > LIMITS.PHONE_MAX) {
      showToast(`Phone number must be ${LIMITS.PHONE_MAX} characters or fewer.`, 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const updates = { displayName, email, phoneNumber };
      await updateDoc(doc(db, 'users', userProfile.uid), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated(updates);
      onClose();
      showToast('Profile updated successfully.', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userProfile.uid}`);
      showToast('Unable to update profile right now.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="bg-white rounded-2xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-7 sm:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <h2
              id="profile-modal-title"
              className="font-display text-2xl font-medium tracking-tight text-slate-900"
            >
              Edit Profile
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile dialog"
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="profile-display-name"
                className="text-xs font-medium text-slate-600 block"
              >
                Display Name
              </label>
              <div className="relative">
                <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="profile-display-name"
                  type="text"
                  required
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  value={formData.displayName}
                  onChange={(e) => setFormData((prev) => ({ ...prev, displayName: e.target.value }))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2.5 focus:bg-white focus:border-emerald-600 outline-none text-sm text-slate-900 transition-colors"
                  placeholder="Your name"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-email"
                className="text-xs font-medium text-slate-600 block"
              >
                Contact Email (optional)
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="profile-email"
                  type="email"
                  maxLength={LIMITS.EMAIL_MAX}
                  value={formData.email}
                  onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2.5 focus:bg-white focus:border-emerald-600 outline-none text-sm text-slate-900 transition-colors"
                  placeholder="you@example.com"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Private to you and administrators. Admin privileges are verified via Google sign-in.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-phone"
                className="text-xs font-medium text-slate-600 block"
              >
                Phone Number (optional)
              </label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={LIMITS.PHONE_MAX}
                  value={formData.phoneNumber}
                  onChange={(e) => setFormData((prev) => ({ ...prev, phoneNumber: e.target.value }))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2.5 focus:bg-white focus:border-emerald-600 outline-none text-sm text-slate-900 transition-colors"
                  placeholder="+1 (555) 000-0000"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-emerald-600 text-white py-3 rounded-lg font-medium text-sm hover:bg-emerald-700 transition-colors disabled:opacity-50 cursor-pointer mt-2"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      </motion.div>
    </motion.div>
  );
}
