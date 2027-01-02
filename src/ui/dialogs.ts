/**
 * Cross-platform dialogs. react-native-web's Alert is a no-op, so the browser uses window.confirm/alert.
 */
import { Alert, Platform, ToastAndroid } from 'react-native';

export function confirm(title: string, message: string, okLabel = 'OK', destructive = false): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: okLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function info(title: string, message: string): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}

let webToastTimer: ReturnType<typeof setTimeout> | null = null;

export function toast(message: string): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.SHORT);
    return;
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    let el = document.getElementById('pawket-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pawket-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('data-testid', 'toast');
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '96px',
        transform: 'translateX(-50%)',
        background: 'rgba(20,20,20,0.9)',
        color: '#FFFFFF',
        padding: '10px 16px',
        borderRadius: '20px',
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        zIndex: '9999',
        pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.display = 'block';
    if (webToastTimer) clearTimeout(webToastTimer);
    webToastTimer = setTimeout(() => {
      if (el) el.style.display = 'none';
    }, 2000);
    return;
  }
  Alert.alert(message);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
