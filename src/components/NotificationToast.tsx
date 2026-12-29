import React from 'react';
import { ActiveNotification, Language } from '../types/calendar';
import { getTranslation } from '../utils/i18n';
import { Bell, X } from 'lucide-react';
import { getSharedAudioContext } from '../utils/ambientAudio';

interface NotificationToastProps {
  notifications: ActiveNotification[];
  onDismiss: (id: string) => void;
  onOpenEvent: (eventId: string) => void;
  language: Language;
}

export function playReminderSound(): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

export const NotificationToast: React.FC<NotificationToastProps> = ({
  notifications,
  onDismiss,
  onOpenEvent,
  language,
}) => {
  const t = getTranslation(language);

  if (notifications.length === 0) return null;

  return (
    <div className="fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 w-[min(92vw,390px)] pointer-events-none">
      {notifications.map((n) => (
        <div
          key={n.id}
          role="status"
          aria-live="polite"
          className="pointer-events-auto w-full bg-white/90 dark:bg-[#2C2C2E]/90 [.amoled-mode_&]:bg-[#1C1C1E]/95 text-[#1C1C1E] dark:text-[#F5F5F7] backdrop-blur-2xl backdrop-saturate-[180%] rounded-full px-4 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.12)] dark:shadow-[0_10px_32px_rgba(0,0,0,0.52)] border border-black/[0.06] dark:border-white/[0.12] z-[60] flex items-center justify-between gap-2.5 animate-fade-in"
        >
          <button
            type="button"
            onClick={() => onOpenEvent(n.eventId)}
            className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 text-left min-h-[36px]"
          >
            <div className="w-7 h-7 rounded-full bg-[#007AFF] text-white shrink-0 flex items-center justify-center shadow-[0_2px_8px_rgba(0,122,255,0.35)]">
              <Bell className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[12.5px] font-semibold tracking-tight truncate">{n.title}</span>
                <span className="text-[10px] text-[#86868B] dark:text-white/55 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {n.timeString}
                </span>
              </div>
              {n.message && (
                <div className="text-[11px] text-[#6E6E73] dark:text-white/70 truncate leading-tight">
                  {n.message}
                </div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onDismiss(n.id)}
            aria-label={t.done}
            title={t.done}
            className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full flex items-center justify-center text-[#86868B] hover:text-[#1C1C1E] dark:text-white/60 dark:hover:text-white active:scale-90 transition-all cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
