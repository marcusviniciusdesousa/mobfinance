import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from 'expo-router';

/**
 * Barramento mínimo para avisar as telas de que os dados do Supabase mudaram
 * (lançamento salvo pelo botão "+" global, reconexão com a internet, etc.).
 */
const listeners = new Set<() => void>();

export function notifyDataChanged(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn('[dataRefresh] Listener falhou:', error);
    }
  });
}

export function useOnDataChanged(callback: () => void): void {
  const ref = useRef(callback);
  ref.current = callback;

  useEffect(() => {
    const listener = () => ref.current();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}

/**
 * Para telas de navegação: só recarrega se a tela estiver em foco. As telas fora de foco
 * já recarregam ao ganhar foco (useFocusEffect), então não há carga duplicada.
 */
export function useOnDataChangedWhenFocused(callback: () => void): void {
  const ref = useRef(callback);
  ref.current = callback;
  const focusedRef = useRef(true);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      return () => {
        focusedRef.current = false;
      };
    }, [])
  );

  useEffect(() => {
    const listener = () => {
      if (focusedRef.current) ref.current();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
