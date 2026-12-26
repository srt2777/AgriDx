import { Toaster } from 'sonner';
import { useTheme } from '@/hooks/useTheme';
import 'sonner/dist/styles.css';

/** Sonner toasts follow the active theme. New-version glass is in delight.css. */
export function ThemedToaster() {
  const theme = useTheme();
  return (
    <Toaster
      theme={theme}
      position="top-center"
      duration={3200}
      closeButton
      offset={16}
      toastOptions={{ className: 'nv-toast' }}
    />
  );
}
