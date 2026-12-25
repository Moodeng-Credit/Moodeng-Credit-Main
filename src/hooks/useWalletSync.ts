import { useCallback, useEffect, useRef, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useAccount, useAccountEffect, useDisconnect } from 'wagmi';

import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';

import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';
import {
   completeWalletChangeIntent,
   getWalletChangeDisposition,
   getWalletChangeIntent,
   reportWalletChangeFailure
} from '@/lib/walletChangeIntent';
import {
   areWalletAddressesEqual,
   formatWalletAddressShort,
   getWalletProviderFromConnector,
   isBaseWalletProvider,
   isOpenfortWalletProvider
} from '@/lib/walletProvider';
import { updateUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';

// Sentences around a wallet address or an error can't be looked up by the page translator, so each language is here.
interface WalletToastWords {
   connected: (address: string) => string;
   savedTo: (address: string) => string;
   notSaved: (error: string) => string;
   unknownError: string;
}
const WALLET_TOAST_WORDS: Record<LocaleCode, WalletToastWords> = {
   en: {
      connected: (address) => `Successfully connected to ${address}`,
      savedTo: (address) =>
         `This account is saved to ${address}. Switch back to that wallet, or update the saved wallet from Account Settings.`,
      notSaved: (error) => `Could not save wallet connection. This might occur if the wallet is already in use.\n\nError: ${error}`,
      unknownError: 'Unknown error'
   },
   fil: {
      connected: (address) => `Nakakonekta na sa ${address}`,
      savedTo: (address) =>
         `Naka-save ang account na ito sa ${address}. Bumalik sa wallet na iyon, o palitan ang naka-save na wallet sa mga setting ng account.`,
      notSaved: (error) => `Hindi ma-save ang wallet connection. Puwede itong mangyari kung ginagamit na ang wallet.\n\nError: ${error}`,
      unknownError: 'Hindi kilalang error'
   },
   id: {
      connected: (address) => `Berhasil terhubung ke ${address}`,
      savedTo: (address) =>
         `Akun ini tersimpan dengan dompet ${address}. Kembali ke dompet itu, atau ganti dompet yang tersimpan di Pengaturan akun.`,
      notSaved: (error) => `Koneksi dompet tidak bisa disimpan. Ini bisa terjadi kalau dompetnya sudah dipakai.\n\nError: ${error}`,
      unknownError: 'Error tidak diketahui'
   },
   th: {
      connected: (address) => `เชื่อมต่อกับ ${address} สำเร็จแล้ว`,
      savedTo: (address) =>
         `บัญชีนี้บันทึกไว้กับกระเป๋าเงิน ${address} เปลี่ยนกลับไปใช้กระเป๋าเงินนั้น หรืออัปเดตกระเป๋าเงินที่บันทึกไว้ในการตั้งค่าบัญชี`,
      notSaved: (error) => `บันทึกการเชื่อมต่อกระเป๋าเงินไม่สำเร็จ อาจเกิดจากกระเป๋าเงินนี้ถูกใช้งานอยู่แล้ว\n\nข้อผิดพลาด: ${error}`,
      unknownError: 'ไม่ทราบสาเหตุ'
   },
   vi: {
      connected: (address) => `Đã kết nối thành công với ${address}`,
      savedTo: (address) =>
         `Tài khoản này được lưu với ví ${address}. Hãy chuyển lại ví đó, hoặc cập nhật ví đã lưu trong Cài đặt tài khoản.`,
      notSaved: (error) => `Không lưu được kết nối ví. Điều này có thể xảy ra nếu ví đã được sử dụng.\n\nLỗi: ${error}`,
      unknownError: 'Không xác định'
   }
};
const walletToastWords = () => WALLET_TOAST_WORDS[resolveLocaleCode(document.documentElement.lang) ?? 'en'];

/**
 * Hook to synchronize wallet connection with user's stored wallet address
 *
 * This hook handles:
 * 1. Keeping wallet connected when user logs in to the same account (stored wallet matches connected wallet)
 * 2. Disconnecting wallet when user switches to a different account (stored wallet differs from connected wallet)
 * 3. Allowing initial wallet connection when no stored wallet exists
 * 4. Saving the most recent wallet address as the stored wallet
 * 5. Showing error toast when wallet is already attached to another account
 */
export function useWalletSync() {
   const dispatch = useDispatch<AppDispatch>();
   const account = useAccount();
   const { disconnect } = useDisconnect();
   const navigate = useNavigate();
   const { openConnectModal } = useConnectModal();
   const { showToast } = useToast();

   const username = useSelector((state: RootState) => state.auth.username);
   const userId = useSelector((state: RootState) => state.auth.user?.id);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);
   const storedWalletAddress = useSelector((state: RootState) => state.auth.user?.walletAddress);
   const storedWalletChainId = useSelector((state: RootState) => state.auth.user?.walletChainId);
   const storedWalletConnectorName = useSelector((state: RootState) => state.auth.user?.walletConnectorName);
   const storedWalletProvider = useSelector((state: RootState) => state.auth.user?.walletProvider);
   const userRole = useSelector((state: RootState) => state.auth.user?.userRole);
   const [hasShownWalletPrompt, setHasShownWalletPrompt] = useState(false);
   const isConnecting = useRef(false);

   const showSuccessToast = useCallback(
      (address: string) => {
         showToast(
            TOAST_TYPES.SUCCESS,
            'Wallet Connected',
            walletToastWords().connected(`${address.slice(0, 6)}...${address.slice(-4)}`),
            undefined,
            undefined
         );
      },
      [showToast]
   );

   // Track connection intent to show success toast
   useAccountEffect({
      onConnect: () => {
         isConnecting.current = true;
      },
      onDisconnect: () => {
         isConnecting.current = false;
      }
   });

   // Consolidated Success Logic: Fires for BOTH initial connection (after DB update)
   // and reconnection (immediately on connect)
   useEffect(() => {
      if (!isConnecting.current || !account.address || !storedWalletAddress) return;

      if (account.address.toLowerCase() === storedWalletAddress.toLowerCase()) {
         showSuccessToast(account.address);
         const walletChangeIntent = getWalletChangeIntent();
         if (walletChangeIntent?.status === 'active' && walletChangeIntent.previousAddress === storedWalletAddress.toLowerCase()) {
            completeWalletChangeIntent(walletChangeIntent.id);
         }
         isConnecting.current = false; // Reset intent so it doesn't fire again on re-renders
      }
   }, [account.address, storedWalletAddress, showSuccessToast]);

   useEffect(() => {
      if (!isAuthChecked || !username || !userId || !account.isConnected || !account.address) {
         return;
      }

      const connectedAddress = account.address.toLowerCase();
      const walletProvider = getWalletProviderFromConnector({
         connectorId: account.connector?.id,
         connectorName: account.connector?.name
      });
      const walletChangeIntent = getWalletChangeIntent();
      const walletChangeDisposition = getWalletChangeDisposition({
         intent: walletChangeIntent,
         storedAddress: storedWalletAddress,
         connectedAddress,
         role: userRole
      });

      // The Instant Wallet is driven directly through the Openfort SDK, never through wagmi. If it
      // ever shows up here anyway, it's the borrower's own wallet — not a wrong one to reject.
      if (isOpenfortWalletProvider(walletProvider)) {
         return;
      }

      // A borrower whose saved wallet is the Instant Wallet (incl. ones moved over from a Base
      // Account by the team, Nov 2026) has no use for a wagmi wallet: the browser just
      // auto-reconnected the old one. Drop it quietly — a "Saved wallet mismatch" toast here only
      // confused people, and repay already ignores wagmi for them (useActivePaymentMethod).
      if (userRole === 'borrower' && isOpenfortWalletProvider(storedWalletProvider)) {
         disconnect();
         return;
      }

      if (userRole === 'borrower' && !isBaseWalletProvider(walletProvider)) {
         showToast(
            TOAST_TYPES.ERROR,
            'Use your Instant Wallet or a Base Account',
            'Borrowers use their Instant Wallet (or a Base Account, if they prefer) so loans and repayments stay tied to one public record.',
            undefined,
            undefined
         );
         disconnect();
         return;
      }

      if (walletChangeDisposition === 'cancelled-change') {
         disconnect();
         return;
      }

      // Mismatch enforcement is borrower-only on purpose. A borrower's saved wallet is
      // their locked Base Account — their on-chain identity/repayment anchor — so a
      // different wallet must be rejected. A lender's saved wallet is NOT load-bearing:
      // funding uses the live-connected wallet (UserCard) and repayment uses the per-loan
      // lender_wallet snapshot (UserPay), so locking lenders to one address protects
      // nothing and only causes friction. Previously this ran for everyone, which showed
      // lenders a "reconnect your saved wallet" toast at the same instant the save effect
      // below silently overwrote that saved wallet — a contradiction. For lenders we let
      // the saved value simply follow the connected wallet; fraud is handled out-of-band
      // (detection + review), not by gating the wallet UX here.
      if (walletChangeDisposition === 'borrower-mismatch' && storedWalletAddress) {
         if (!areWalletAddressesEqual(connectedAddress, storedWalletAddress)) {
            // Wallet mismatch - account switch detected, disconnect it
            showToast(
               TOAST_TYPES.ERROR,
               'Saved wallet mismatch',
               walletToastWords().savedTo(formatWalletAddressShort(storedWalletAddress)),
               undefined,
               undefined
            );
            disconnect();
         }
      }
      // Lenders, or anyone with no stored wallet: allow the connection.
   }, [
      account.address,
      account.connector?.id,
      account.connector?.name,
      account.isConnected,
      account.status,
      disconnect,
      isAuthChecked,
      showToast,
      storedWalletAddress,
      storedWalletProvider,
      userId,
      username,
      userRole
   ]);

   // Track when wallet connection reminder has been shown
   useEffect(() => {
      if (!username || !storedWalletAddress || account.isConnected || hasShownWalletPrompt) {
         return;
      }

      setHasShownWalletPrompt(true);
   }, [username, storedWalletAddress, account.isConnected, hasShownWalletPrompt]);

   // Save wallet address when user connects a wallet
   useEffect(() => {
      if (!isAuthChecked || !username || !userId || !account.isConnected || !account.address) return;

      const connectedAddress = account.address.toLowerCase();
      const storedAddress = storedWalletAddress?.toLowerCase();
      const walletProvider = getWalletProviderFromConnector({
         connectorId: account.connector?.id,
         connectorName: account.connector?.name
      });
      const walletConnectorName = account.connector?.name ?? null;
      const walletChainId = account.chainId ?? null;
      const walletChangeIntent = getWalletChangeIntent();
      const walletChangeDisposition = getWalletChangeDisposition({
         intent: walletChangeIntent,
         storedAddress,
         connectedAddress,
         role: userRole
      });
      const isExplicitWalletChange = walletChangeDisposition === 'explicit-change';

      // The Instant Wallet is driven directly through the Openfort SDK, never through wagmi. If it
      // ever shows up here anyway, it's the borrower's own wallet — not a wrong one to reject.
      if (isOpenfortWalletProvider(walletProvider)) {
         return;
      }

      if (userRole === 'borrower' && !isBaseWalletProvider(walletProvider)) {
         return;
      }

      const shouldUpdateAddress = connectedAddress !== storedAddress;
      const shouldUpdateProvider =
         connectedAddress === storedAddress &&
         (storedWalletProvider !== walletProvider ||
            storedWalletConnectorName !== walletConnectorName ||
            (walletChainId !== null && storedWalletChainId !== walletChainId));

      if (shouldUpdateAddress && storedAddress && walletChangeDisposition === 'cancelled-change') {
         completeWalletChangeIntent(walletChangeIntent.id);
         disconnect();
         return;
      }

      if (shouldUpdateAddress && storedAddress && walletChangeDisposition === 'borrower-mismatch') {
         return;
      }

      if (shouldUpdateAddress || shouldUpdateProvider) {
         dispatch(
            updateUser({
               walletAddress: account.address,
               walletChainId,
               walletConnectorName,
               walletProvider
            })
         )
            .unwrap()
            .then(() => {
               if (shouldUpdateAddress && isExplicitWalletChange && walletChangeIntent) {
                  completeWalletChangeIntent(walletChangeIntent.id);
               }
            })
            .catch((error) => {
               if (walletChangeIntent) {
                  reportWalletChangeFailure(
                     walletChangeIntent.id,
                     'We could not save the new wallet. Your previous wallet is still saved. Please try again.'
                  );
               }
               console.error('Failed to save wallet address:', error);

               // Check if it's a duplicate wallet constraint error
               const errorMessage = error?.message || '';
               const errorCode = error?.code || '';

               if (errorCode === '23505' && errorMessage.includes('users_wallet_address_key')) {
                  // Wallet is already saved on another account. Each wallet may belong to only
                  // one account — this is what prevents self-lending (the same person acting as
                  // both borrower and lender on one wallet) and the fraud it enables. Borrowers
                  // get the hard toast (their saved wallet is their locked identity). Lenders
                  // were previously swallowed here silently, which left the wallet connected in
                  // the browser but never saved — an invisible dead end that also broke the
                  // Coinbase onramp (no destination wallet on file). Route lenders to a dedicated
                  // page that explains the rule and offers a way forward.
                  disconnect();
                  if (userRole === 'borrower') {
                     showToast(
                        TOAST_TYPES.ERROR,
                        'Wallet Already Attached',
                        'This wallet is already connected to another account. Please use a different wallet or disconnect it from the other account first.',
                        undefined,
                        undefined
                     );
                  } else {
                     navigate('/onboarding/wallet/blocked', { replace: true });
                  }
                  return;
               } else if (/wallet is locked/i.test(errorMessage)) {
                  // The database keeps a borrower's wallet fixed while a request is open or a loan is
                  // unpaid (a lender pays the wallet saved on the request). Say so plainly.
                  disconnect();
                  showToast(
                     TOAST_TYPES.ERROR,
                     'Wallet can’t change right now',
                     'You have an open loan request or an unpaid loan, so your wallet stays the same until it’s closed. Cancel the request or repay the loan, then switch wallets.',
                     undefined,
                     undefined
                  );
                  return;
               } else if (/auth|session|jwt|authenticated/i.test(errorMessage)) {
                  showToast(
                     TOAST_TYPES.ERROR,
                     'Sign in again',
                     'Your login session expired before Moodeng could lock this wallet. Please sign in again, then connect your wallet.',
                     undefined,
                     undefined
                  );
               } else {
                  // Generic error with logs
                  const errorDetails = `Code: ${errorCode}\nMessage: ${errorMessage}`;
                  showToast(
                     TOAST_TYPES.ERROR,
                     'Failed to Connect Wallet',
                     walletToastWords().notSaved(errorMessage || walletToastWords().unknownError),
                     undefined,
                     undefined
                  );
                  console.error('Wallet connection error details:', errorDetails);
               }

               // Disconnect the wallet on error
               disconnect();
            });
      }
   }, [
      account.isConnected,
      account.address,
      account.chainId,
      account.connector?.id,
      account.connector?.name,
      isAuthChecked,
      username,
      userId,
      storedWalletAddress,
      storedWalletChainId,
      storedWalletConnectorName,
      storedWalletProvider,
      userRole,
      dispatch,
      showToast,
      disconnect,
      navigate
   ]);

   return {
      isWalletConnected: account.isConnected,
      walletAddress: account.address,
      storedWalletAddress,
      shouldConnectWallet: Boolean(username && storedWalletAddress && !account.isConnected),
      openConnectModal
   };
}
