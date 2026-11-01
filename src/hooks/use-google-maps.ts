'use client';

import { useState, useEffect } from 'react';
import { useJsApiLoader } from '@react-google-maps/api';

const LIBRARIES: ('places' | 'drawing' | 'geometry' | 'visualization')[] = [
  'places',
  'drawing',
  'geometry',
  'visualization',
];

let globalAuthFailed = false;
const authFailureListeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  const prevHandler = (window as any).gm_authFailure;
  (window as any).gm_authFailure = () => {
    globalAuthFailed = true;
    authFailureListeners.forEach((cb) => cb());
    if (typeof prevHandler === 'function') {
      try {
        prevHandler();
      } catch {}
    }
  };
}

export function useGoogleMapsScript() {
  const apiKey = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '').trim();
  const [authFailure, setAuthFailure] = useState<boolean>(
    () => globalAuthFailed || !apiKey
  );

  const loader = useJsApiLoader({
    id: apiKey ? 'google-map-script' : 'google-map-script-nokey',
    googleMapsApiKey: apiKey,
    libraries: LIBRARIES,
  });

  useEffect(() => {
    if (!apiKey) {
      setAuthFailure(true);
      return;
    }
    if (globalAuthFailed) {
      setAuthFailure(true);
    }

    const handleFailure = () => setAuthFailure(true);
    authFailureListeners.add(handleFailure);

    // Also check if a prior keyless script tag is lingering in the DOM from before env reload
    if (typeof document !== 'undefined') {
      const existingScript = document.getElementById(
        'google-map-script'
      ) as HTMLScriptElement | null;
      if (
        existingScript &&
        existingScript.src &&
        existingScript.src.includes('key=&')
      ) {
        setAuthFailure(true);
      }
    }

    return () => {
      authFailureListeners.delete(handleFailure);
    };
  }, [apiKey]);

  return {
    ...loader,
    authFailure,
  };
}
