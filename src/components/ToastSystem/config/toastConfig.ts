

import type {
   ShowToast,
   ToastPropsType as Toast,
   ToastConfigItem,
   ToastConfigKey,
   ToastData,
   ToastOverrides
} from '@/components/ToastSystem/types';
import { TOAST_TYPES } from '@/components/ToastSystem/types';

// Re-export types for backward compatibility
export { TOAST_TYPES };
export type { ShowToast, Toast, ToastConfigKey, ToastData, ToastOverrides };

export const TOAST_SETTINGS = {
   DEFAULT_DURATION: 5000,
   // Errors usually carry a next step (and sometimes a button); 5s was too short to read on a phone.
   ERROR_DURATION: 8000,
   MAX_TOASTS: 5,
   POSITION: 'bottom-right'
} as const;

export const TOAST_VARIANTS = {
   success: {
      icon: '/comment-check.svg',
      iconBg: 'bg-green-100',
      iconColor: 'text-green-600',
      textColor: 'text-green-700'
   },
   info: {
      icon: 'fas fa-fingerprint',
      iconBg: 'bg-blue-200',
      iconColor: 'text-blue-600',
      textColor: 'text-blue-700'
   },
   error: {
      icon: '/comment-xmark.svg',
      iconBg: 'bg-pink-100',
      iconColor: 'text-pink-500',
      textColor: 'text-pink-500'
   },
   warning: {
      icon: 'fas fa-wifi',
      iconBg: 'bg-yellow-100',
      iconColor: 'text-yellow-600',
      textColor: 'text-yellow-700'
   }
} as const;

export const TOAST_CONFIGS: Record<string, ToastConfigItem> = {
   funding_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Thank You!',
      message: 'Funding Successful!',
      buttonText: 'Review Funding Details',
      buttonAction: 'review_funding',
      route: '/dashboard'
   },

   repayment_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Thank You!',
      message: 'Repayment Successful!',
      buttonText: 'Review Repayment Details',
      buttonAction: 'review_repayment',
      route: '/dashboard'
   },

   // The money went, our own note of it did not: it stays until she closes it (useToast caller passes autoClose: false).
   payment_recording: {
      toastType: TOAST_TYPES.WARNING,
      title: 'Payment sent',
      message: 'Your payment went through. We are still writing it down. Do not pay again.',
      buttonText: 'Message us',
      buttonAction: 'open_support_chat'
   },

   verification_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Verification Successful!',
      message: 'Congratulations on verifying.',
      buttonText: 'Continue Loan Request',
      buttonAction: 'continue_loan_request',
      route: '/dashboard'
   },

   loan_created: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Loan Request Created!',
      message: 'Your request is now live for moo-lenders to review.',
      buttonText: 'View Active Loans',
      buttonAction: 'view_active_loans',
      route: '/dashboard'
   },

   funding_error: {
      toastType: TOAST_TYPES.ERROR,
      title: "It's awkward 😅",
      message: 'We were unable to process payment for your funding.',
      buttonText: 'Try Again?',
      buttonAction: 'retry_funding'
   },

   network_error: {
      toastType: TOAST_TYPES.WARNING,
      title: 'Network Error!',
      message: 'Please check your Internet Connection',
      buttonText: 'Try Again?',
      buttonAction: 'retry_network'
   },

   points_earned: {
      toastType: TOAST_TYPES.INFO,
      title: 'You Earned IOU Points!',
      message: (points: number | string) => `You've received ${points} IOU Points!`,
      buttonText: 'Check IOU Points Balance',
      buttonAction: 'check_points_balance',
      customIcon: 'fas fa-coins',
      route: '/dashboard'
   },

   insufficient_funds: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Insufficient Funds',
      message: 'Transaction declined due to insufficient funds.',
      buttonText: 'Change Funding Source',
      buttonAction: 'change_funding_source',
      route: '/dashboard'
   },

   transaction_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Transaction Error',
      message: 'An error occurred during the transaction. Please try again.',
      buttonText: 'Try again?',
      buttonAction: 'retry_transaction'
   },

   transaction_rejected: {
      toastType: TOAST_TYPES.WARNING,
      title: 'Transaction Declined',
      message: 'You declined the transaction in your wallet. No funds were moved.',
      buttonText: 'Try again?',
      buttonAction: 'retry_transaction'
   },

   wrong_network: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Wrong Network',
      message: 'Your wallet is connected to the wrong network. Switch networks and try again.',
      buttonText: 'Try again?',
      buttonAction: 'retry_transaction'
   },

   verification_failed: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Verification Failed!',
      message: 'Account verification failed. Please try again.',
      buttonText: 'Try Again?',
      buttonAction: 'retry_verification',
      customIcon: 'fas fa-lock'
   },

   server_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Server Error!',
      message: 'An error occurred on the server. Please try again later.',
      buttonText: 'Try Again?',
      buttonAction: 'retry_action'
   },

   worldid_connection_error: {
      toastType: TOAST_TYPES.ERROR,
      title: "We couldn't finish verifying",
      message: "We lost the connection to World ID while confirming your verification. This is on our side, not yours — message us and we'll get you sorted.",
      buttonText: 'Contact us',
      buttonAction: 'open_support_chat'
   },

   loan_error: {
      toastType: TOAST_TYPES.ERROR,
      title: "It's awkward 😅",
      message: 'We were unable to process your loan request.',
      buttonText: 'Try Again?',
      buttonAction: 'retry_loan_request'
   },

   login_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Login Failed',
      message: (error: string | number) => error.toString() || 'Unable to log in. Please try again.',
      buttonText: 'Try Again',
      buttonAction: 'retry_login'
   },

   register_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Registration Failed',
      message: (error: string | number) => error.toString() || 'Unable to register. Please try again.',
      buttonText: 'Try Again',
      buttonAction: 'retry_register'
   },

   email_exists: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Email Already Registered',
      message: () => 'An account already exists with this email. Please sign in or reset your password if you forgot it.',
      buttonText: 'Sign In',
      buttonAction: 'go_to_signin',
      route: '/sign-in'
   },
   password_weak: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Weak Password',
      message: (error: string | number) => error.toString() || 'Password does not meet strength requirements.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   worldid_required: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Verification required',
      message: 'Please verify your identity to create a loan request.',
      buttonText: 'Verify Now',
      buttonAction: 'verify_worldid'
   },

   worldid_verified: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'World ID Verified!',
      message: 'Your World ID has been successfully verified.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   password_reset_sent: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Reset Link Sent',
      message: 'A password reset link has been sent to your email.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   network_required: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Network Selection Required',
      message: 'Please select a network and coin type.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   invalid_amount: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Invalid Amount',
      message: 'Please enter a valid loan amount greater than 0.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   amount_exceeds_limit: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Amount Exceeds Limit',
      message: 'The loan amount exceeds your available credit limit.',
      buttonText: 'View Credit Limit',
      buttonAction: 'view_credit_score'
   },

   repayment_too_low: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Repayment Too Low',
      message: 'Repayment must be at least $1 more than the amount you borrow.',
      buttonText: 'OK',
      buttonAction: 'acknowledge'
   },

   loan_limit_reached: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Loan Limit Reached',
      message: 'You have reached your maximum number of active loans.',
      buttonText: 'View Profile',
      buttonAction: 'view_profile',
      route: '/profile'
   },

   profile_updated: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Profile Updated!',
      message: 'Your profile has been updated successfully.',
      buttonText: 'View Profile',
      buttonAction: 'view_profile',
      route: '/profile'
   },

   user_update_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Update Successful!',
      message: 'User information updated successfully.',
      buttonText: 'Continue',
      buttonAction: 'continue',
      route: '/profile'
   },

   user_update_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Update Failed',
      message: (error: string | number) => error.toString() || 'Failed to update user information.',
      buttonText: 'Try Again',
      buttonAction: 'retry_update'
   },

   loan_update_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Loan Updated!',
      message: 'Loan has been updated successfully.',
      buttonText: 'View Loans',
      buttonAction: 'view_loans',
      route: '/dashboard'
   },

   loan_update_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Update Failed',
      message: (error: string | number) => error.toString() || 'Failed to update loan.',
      buttonText: 'Try Again',
      buttonAction: 'retry_loan_update'
   },

   loan_edit_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Loan Edited!',
      message: 'Loan has been edited successfully.',
      buttonText: 'View Loans',
      buttonAction: 'view_loans',
      route: '/dashboard'
   },

   loan_edit_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Edit Failed',
      message: (error: string | number) => error.toString() || 'Failed to edit loan.',
      buttonText: 'Try Again',
      buttonAction: 'retry_loan_edit'
   },

   loan_delete_success: {
      toastType: TOAST_TYPES.SUCCESS,
      title: 'Loan Deleted!',
      message: 'Loan has been deleted successfully.',
      buttonText: 'View Loans',
      buttonAction: 'view_loans',
      route: '/dashboard'
   },

   loan_delete_error: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Delete Failed',
      message: (error: string | number) => error.toString() || 'Failed to delete loan.',
      buttonText: 'Try Again',
      buttonAction: 'retry_loan_delete'
   },

   session_expired: {
      toastType: TOAST_TYPES.WARNING,
      title: 'Session Expired',
      message: 'Your session has expired. Please log in again.',
      buttonText: 'Log In',
      buttonAction: 'go_to_login',
      route: '/sign-in',
      customIcon: 'fas fa-clock'
   },

   unauthorized: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Unauthorized',
      message: 'You are not authorized. Please log in.',
      buttonText: 'Log In',
      buttonAction: 'go_to_login',
      route: '/sign-in'
   },

   worldid_already_used: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Duplicate Account Not Allowed',
      message: 'We do not allow duplicate accounts. This World ID is already connected to an existing Moodeng account.',
      customIcon: 'fas fa-exclamation-triangle'
   },

   wallet_missing: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Wallet Not Connected',
      message: 'Please connect your wallet to continue.'
   },

   wallet_unreachable: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Wallet Not Responding',
      message:
         "We couldn't reach your wallet on this device. If you approve the request in your wallet now, it will still be recorded — please don't send it again. Otherwise reconnect here."
   },

   worldid_not_completed: {
      toastType: TOAST_TYPES.WARNING,
      title: 'Verification Not Completed',
      message: 'You did not complete World ID verification. You can try again anytime.'
   },

   worldid_credential_missing: {
      toastType: TOAST_TYPES.WARNING,
      title: 'World ID Not Verified Yet',
      message:
         'Your World App needs an Orb verification or a passport added before it can verify you. You can verify with your ID instead.'
   },

   worldid_credential_pending: {
      toastType: TOAST_TYPES.WARNING,
      title: 'World ID Still Processing',
      message: 'World App is still finishing your verification. Try again in a few hours, or verify with your ID instead.'
   },

   worldid_connection_failed: {
      toastType: TOAST_TYPES.WARNING,
      title: "Couldn't Reach World App",
      message: 'The connection to World App dropped before verification finished. Please try again.'
   },

   worldid_unavailable: {
      toastType: TOAST_TYPES.ERROR,
      title: 'World ID Unavailable',
      message: "World ID verification isn't working right now. Please verify with your ID instead, or try again later."
   },

   self_lending_not_allowed: {
      toastType: TOAST_TYPES.ERROR,
      title: 'Cannot Lend to Yourself',
      message: 'You cannot lend to your own loan request. Please lend to other users.',
      buttonText: 'View Other Loans',
      buttonAction: 'view_other_loans',
      route: '/dashboard'
   }
} as const;
