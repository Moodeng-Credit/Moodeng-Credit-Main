

import { type FC, useCallback, useEffect, useState } from 'react';



import { TOAST_VARIANTS } from '@/components/ToastSystem/config/toastConfig';
import { type ToastData, type ToastPropsType } from '@/components/ToastSystem/types';

interface SvgIconProps {
   src: string;
   className?: string;
}

const SvgIcon: FC<SvgIconProps> = ({ src, className }) => {
   return <img src={src} className={className} alt="" width={16} height={16} />;
};

interface ToastProps extends ToastPropsType {
   onClose: (id: number) => void;
   onAction?: (action: string, customData: ToastData) => void;
   duration?: number;
   autoClose?: boolean;
}

const Toast: FC<ToastProps> = ({
   id,
   toastType,
   title,
   message,
   buttonText,
   buttonAction,
   emoji,
   customIcon,
   customData,
   onClose,
   onAction,
   duration = 5000,
   autoClose = true
}) => {
   const [isVisible, setIsVisible] = useState(false);
   const [isLeaving, setIsLeaving] = useState(false);

   const variant = TOAST_VARIANTS[toastType as keyof typeof TOAST_VARIANTS] || TOAST_VARIANTS.info;
   const iconToUse = customIcon || variant.icon;

   const handleClose = useCallback(() => {
      setIsLeaving(true);
      setTimeout(() => {
         onClose(id);
      }, 300);
   }, [onClose, id]);

   useEffect(() => {
      if (autoClose && duration > 0) {
         const timer = setTimeout(() => {
            handleClose();
         }, duration);

         return () => clearTimeout(timer);
      }
   }, [autoClose, duration, handleClose]);

   useEffect(() => {
      const timer = setTimeout(() => setIsVisible(true), 10);
      return () => clearTimeout(timer);
   }, []);

   const handleAction = () => {
      if (onAction && buttonAction) {
         onAction(buttonAction, customData || {});
      }
      handleClose();
   };

   return (
      <div
         role={toastType === 'error' || toastType === 'warning' ? 'alert' : 'status'}
         className={`
        pointer-events-auto relative flex shadow-lg rounded border border-gray-200 dark:border-[#2e203d] bg-white dark:bg-[#21162c] max-w-[320px] mb-4
        transform transition-all duration-300 ease-in-out motion-reduce:transform-none motion-reduce:transition-opacity
        ${isVisible && !isLeaving ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0'}
        ${isLeaving ? 'translate-x-full opacity-0' : ''}
      `}
      >
         <button type="button" aria-label="Close" className="absolute -top-1 -right-1 flex h-11 w-11 items-center justify-center text-black hover:text-gray-700 dark:text-[#f0e9f8] dark:hover:text-white z-10" onClick={handleClose}>
            <i className="fas fa-times text-xs"></i>
         </button>

         <div className={`flex flex-col justify-center items-center ${variant.iconBg} w-10 relative rounded-l`}>
            <div className={`${variant.iconColor} text-xs font-bold`}>
               {iconToUse.endsWith('.svg') ? <SvgIcon src={iconToUse} className="w-4 h-4" /> : <i className={iconToUse}></i>}
            </div>
         </div>

         <div className="p-4 flex-1 pr-8">
            <p className="font-extrabold text-[13px] leading-tight flex items-center gap-1">
               <span>{title}</span>
               {emoji ? <span>{emoji}</span> : null}
            </p>
            <p className="text-[13px] leading-tight font-normal">{message as string}</p>
            {buttonText ? (
               <button
                  type="button"
                  className={`-mb-3 -mt-2 flex min-h-11 items-center text-left text-[13px] font-bold ${variant.textColor} hover:underline`}
                  onClick={handleAction}
               >
                  {buttonText}
               </button>
            ) : null}
         </div>
      </div>
   );
};

export default Toast;
